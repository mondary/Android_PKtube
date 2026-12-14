package expo.modules.pkweb

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.util.Log
import java.io.ByteArrayInputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import javax.xml.parsers.DocumentBuilderFactory
import org.w3c.dom.Element

/** How a device can be reached: a Cast receiver (port 8009), YouTube over DIAL, or both. */
internal class CastDevice(
  val id: String,
  val name: String,
  val host: InetAddress,
  /** Cast receiver port (normally 8009), or null for a DIAL-only device such as a VIDAA TV. */
  val castPort: Int?,
  /** The DIAL applications URL (ends with /apps/), or null. */
  val dialAppsUrl: String?,
  val modelName: String,
  val manufacturer: String,
) {
  val supportsCast: Boolean get() = castPort != null
  val supportsDial: Boolean get() = !dialAppsUrl.isNullOrBlank()

  fun toMap(): Map<String, Any> = mapOf(
    "id" to id,
    "name" to name,
    "model" to modelName,
    "manufacturer" to manufacturer,
    "cast" to supportsCast,
    "dial" to supportsDial,
  )
}

/**
 * Finds the televisions on the local network without the Google Cast SDK:
 * Cast receivers announce themselves over mDNS (`_googlecast._tcp`, read
 * through NsdManager), and YouTube-capable televisions answer an SSDP search
 * for DIAL devices. A device found both ways keeps both transports.
 */
internal class CastDiscovery(private val context: Context) {
  companion object {
    private const val TAG = "CastDiscovery"
    private const val SERVICE_TYPE = "_googlecast._tcp."
    private const val SSDP_ADDRESS = "239.255.255.250"
    private const val SSDP_PORT = 1900
    private const val DIAL_ST = "urn:dial-multiscreen-org:service:dial:1"
    private val IP_KEY = Regex("^(\\d{1,3}\\.\\d{1,3}\\.\\d{1,3}\\.\\d{1,3})[:-]")

    /** The text record of a Cast announcement: the friendly name when there is one. */
    fun txtValue(attributes: Map<String, ByteArray>, key: String): String =
      attributes[key]?.toString(Charsets.UTF_8).orEmpty()

    fun friendlyName(attributes: Map<String, ByteArray>, fallback: String): String {
      val name = txtValue(attributes, "fn").trim()
      return name.ifBlank { fallback }
    }

    /** The LOCATION lines of SSDP M-SEARCH answers. */
    fun ssdpLocations(response: String): List<String> =
      response.lineSequence()
        .filter { it.substringBefore(':').equals("LOCATION", ignoreCase = true) }
        .map { it.substringAfter(':').trim() }
        .filter { it.startsWith("http://") }
        .toList()

    /** friendlyName, manufacturer, modelName and the DIAL Application-URL of a device description. */
    fun parseDeviceDescription(xml: String, applicationUrl: String?): List<String?> {
      val factory = DocumentBuilderFactory.newInstance()
      factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true)
      factory.isNamespaceAware = false
      val document = factory.newDocumentBuilder().parse(ByteArrayInputStream(xml.toByteArray(Charsets.UTF_8)))
      fun text(tag: String): String? =
        document.getElementsByTagName(tag).item(0)?.let { it.textContent.trim().ifBlank { null } }
      return listOf(text("friendlyName"), text("manufacturer"), text("modelName"), applicationUrl?.takeIf { it.isNotBlank() })
    }

    /** The Application-URL response header, whichever its case. */
    fun applicationUrl(headerNames: Map<String, List<String>>): String? =
      headerNames.entries
        .firstOrNull { it.key.equals("Application-URL", ignoreCase = true) }
        ?.value?.lastOrNull()
        ?.trim()
        ?.takeIf { it.isNotBlank() }
  }

  private val executor = Executors.newSingleThreadExecutor()
  private val devices = ConcurrentHashMap<String, CastDevice>()
  private val lock = Any()
  private var nsdManager: NsdManager? = null
  private var scanListener: NsdManager.DiscoveryListener? = null
  private var resolving = ConcurrentHashMap<String, Boolean>()
  private var multicastLock: android.net.wifi.WifiManager.MulticastLock? = null
  private val scanning = AtomicBoolean(false)
  private var lastSsdpAt = 0L

  fun isScanning(): Boolean = scanning.get()

  fun devices(): List<CastDevice> = devices.values.sortedBy { it.name.lowercase() }

  fun start() {
    synchronized(lock) {
      if (scanning.getAndSet(true)) {
        refreshDial()
        return
      }
      startNsd()
      refreshDial()
    }
  }

  fun stop() {
    synchronized(lock) {
      if (!scanning.getAndSet(false)) return
      scanListener?.let { listener -> runCatching { nsdManager?.stopServiceDiscovery(listener) } }
      scanListener = null
      nsdManager = null
      resolving.clear()
    }
  }

  private fun startNsd() {
    val manager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return
    nsdManager = manager
    val listener = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(serviceType: String) = Unit
      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
        Log.w(TAG, "NSD discovery failed: $errorCode")
      }
      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
      override fun onDiscoveryStopped(serviceType: String) = Unit
      override fun onServiceFound(serviceInfo: NsdServiceInfo) {
        resolve(manager, serviceInfo)
      }
      override fun onServiceLost(serviceInfo: NsdServiceInfo) {
        // The device stopped announcing: a receiver that went to standby cannot be reached anyway.
        devices.entries.filter { it.value.name == serviceInfo.serviceName || it.key == serviceInfo.serviceName }
          .forEach { entry ->
            if (!entry.value.supportsDial) devices.remove(entry.key)
            else devices[entry.key] = CastDevice(
              entry.value.id, entry.value.name, entry.value.host, null, entry.value.dialAppsUrl,
              entry.value.modelName, entry.value.manufacturer,
            )
          }
      }
    }
    scanListener = listener
    try {
      manager.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
    } catch (error: Exception) {
      Log.w(TAG, "NSD discoverServices failed: ${error.message}")
    }
  }

  private fun resolve(manager: NsdManager, serviceInfo: NsdServiceInfo) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      runCatching {
        manager.registerServiceInfoCallback(serviceInfo, Runnable::run, object : NsdManager.ServiceInfoCallback {
          override fun onServiceUpdated(info: NsdServiceInfo) = resolved(info)
          override fun onServiceLost() = Unit
          override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) = Unit
          override fun onServiceInfoCallbackUnregistered() = Unit
        })
      }.onFailure { legacyResolve(manager, serviceInfo) }
    } else {
      legacyResolve(manager, serviceInfo)
    }
  }

  @Suppress("DEPRECATION")
  private fun legacyResolve(manager: NsdManager, serviceInfo: NsdServiceInfo) {
    runCatching {
      manager.resolveService(serviceInfo, object : NsdManager.ResolveListener {
        override fun onResolveFailed(info: NsdServiceInfo, errorCode: Int) = Unit
        override fun onServiceResolved(info: NsdServiceInfo) = resolved(info)
      })
    }
  }

  private fun resolved(info: NsdServiceInfo) {
    val host: InetAddress = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      info.hostAddresses.firstOrNull { !it.isLoopbackAddress } ?: return
    } else {
      @Suppress("DEPRECATION")
      info.host ?: return
    }
    val attributes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) info.attributes.orEmpty() else emptyMap()
    val name = friendlyName(attributes, info.serviceName.substringBeforeLast('.'))
    val model = txtValue(attributes, "md").ifBlank { "Chromecast" }
    val id = txtValue(attributes, "id").ifBlank { info.serviceName }
    addCast(CastDevice("cast:$id", name, host, info.port, null, model, "Google"))
  }

  private fun addCast(device: CastDevice) {
    synchronized(lock) {
      // A DIAL description may have arrived first for the same address: merge both transports.
      val existing = devices.values.firstOrNull { it.host == device.host }
      devices[device.id] = if (existing?.supportsDial == true) {
        CastDevice(device.id, device.name, device.host, device.castPort, existing.dialAppsUrl, device.modelName, existing.manufacturer)
      } else {
        device
      }
      if (existing != null && existing.id != device.id) devices.remove(existing.id)
    }
  }

  /** One SSDP round for DIAL devices; answers are collected for a few seconds. */
  fun refreshDial() {
    val now = System.currentTimeMillis()
    if (now - lastSsdpAt < 2_000) return
    lastSsdpAt = now
    executor.execute { ssdpRound() }
  }

  private fun ssdpRound() {
    val locations = ConcurrentHashMap<String, String>()
    val socket = try {
      DatagramSocket(null).apply {
        reuseAddress = true
        broadcast = true
        soTimeout = 500
        bind(InetSocketAddress(0))
      }
    } catch (error: Exception) {
      Log.w(TAG, "SSDP socket unavailable: ${error.message}")
      return
    }
    val lock = acquireMulticastLock()
    try {
      val query = "M-SEARCH * HTTP/1.1\r\nHOST: $SSDP_ADDRESS:$SSDP_PORT\r\nMAN: \"ssdp:discover\"\r\nMX: 2\r\nST: $DIAL_ST\r\n\r\n"
      val data = query.toByteArray(Charsets.US_ASCII)
      val target = InetSocketAddress(InetAddress.getByName(SSDP_ADDRESS), SSDP_PORT)
      repeat(2) {
        socket.send(DatagramPacket(data, data.size, target))
        Thread.sleep(250)
      }
      val buffer = ByteArray(4096)
      val deadline = System.currentTimeMillis() + 3_500
      while (System.currentTimeMillis() < deadline) {
        val packet = DatagramPacket(buffer, buffer.size)
        try {
          socket.receive(packet)
        } catch (_: java.net.SocketTimeoutException) {
          continue
        }
        val response = String(packet.data, 0, packet.length, Charsets.UTF_8)
        if (!response.contains(DIAL_ST)) continue
        ssdpLocations(response).forEach { location -> locations[location] = location }
      }
    } catch (error: Exception) {
      Log.w(TAG, "SSDP search failed: ${error.message}")
    } finally {
      runCatching { socket.close() }
      lock?.let { if (it.isHeld) it.release() }
    }
    locations.keys.forEach { location -> runCatching { fetchDescription(location) } }
  }

  private fun acquireMulticastLock(): android.net.wifi.WifiManager.MulticastLock? = runCatching {
    (context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? android.net.wifi.WifiManager)
      ?.createMulticastLock("pktube-cast-discovery")
      ?.apply { setReferenceCounted(false); acquire() }
  }.getOrNull()

  private fun fetchDescription(location: String) {
    val connection = URL(location).openConnection() as HttpURLConnection
    connection.connectTimeout = 4_000
    connection.readTimeout = 4_000
    try {
      if (connection.responseCode !in 200..299) return
      val appUrl = applicationUrl(connection.headerFields)
      val xml = connection.inputStream.bufferedReader().use { it.readText() }
      val (name, manufacturer, model, application) = parseDeviceDescription(xml, appUrl)
      val host = InetAddress.getByName(URL(location).host)
      val device = CastDevice(
        "dial:" + host.hostAddress,
        name ?: "TV",
        host,
        null,
        application,
        model.orEmpty(),
        manufacturer.orEmpty(),
      )
      if (!device.supportsDial) return
      synchronized(lock) {
        val existing = devices.values.firstOrNull { it.host == host }
        if (existing?.supportsCast == true) {
          devices[existing.id] = CastDevice(
            existing.id, existing.name, existing.host, existing.castPort, device.dialAppsUrl,
            existing.modelName, existing.manufacturer,
          )
        } else {
          if (existing != null) devices.remove(existing.id)
          devices[device.id] = device
        }
      }
    } catch (error: Exception) {
      Log.w(TAG, "DIAL description $location failed: ${error.message}")
    } finally {
      connection.disconnect()
    }
  }
}
