package expo.modules.pkweb

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import java.io.StringReader
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.SocketTimeoutException
import java.net.URL
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import javax.xml.parsers.DocumentBuilderFactory
import org.w3c.dom.Element
import org.xml.sax.InputSource

internal data class CastDevice(
  val name: String,
  val host: InetAddress,
  val castPort: Int? = null,
  val dialAppsUrl: String? = null,
  val dlna: DlnaEndpoints? = null,
  val modelName: String = "",
  val manufacturer: String = "",
  val pkTv: Boolean = false,
) {
  // Keep the paired player separate from Cast: both can run on one box.
  val id: String get() = if (pkTv) "tv:${host.hostAddress}" else "lan:${host.hostAddress}"

  fun merge(other: CastDevice): CastDevice {
    val preferred = if (other.castPort != null || castPort == null) other else this
    return preferred.copy(
      castPort = other.castPort ?: castPort,
      dialAppsUrl = other.dialAppsUrl ?: dialAppsUrl,
      dlna = other.dlna ?: dlna,
      manufacturer = other.manufacturer.ifBlank { manufacturer },
      modelName = preferred.modelName.ifBlank { modelName.ifBlank { other.modelName } },
    )
  }

  fun toMap(): Map<String, Any> = mapOf(
    "id" to id, "name" to name, "model" to modelName, "manufacturer" to manufacturer,
    "cast" to (castPort != null), "dial" to (dialAppsUrl != null), "dlna" to (dlna != null), "pkTv" to pkTv,
  )
}

/** Android DNS-SD and SSDP share a scan lifetime. Only the main thread mutates the device list. */
internal class CastDiscovery(private val context: Context) {
  companion object {
    private const val TAG = "CastDiscovery"
    private val targets = listOf(
      "urn:dial-multiscreen-org:service:dial:1", "urn:dial-multiscreen-org:device:dial:1",
      "urn:schemas-upnp-org:device:MediaRenderer:1", "urn:schemas-upnp-org:device:MediaRenderer:2",
      "urn:schemas-upnp-org:service:AVTransport:1",
    )

    fun friendlyName(attributes: Map<String, ByteArray>, fallback: String): String =
      attributes["fn"]?.toString(Charsets.UTF_8)?.trim()?.ifBlank { null } ?: fallback

    fun ssdpLocations(response: String): List<String> = response.lineSequence()
      .filter { it.substringBefore(':').trim().equals("LOCATION", ignoreCase = true) }
      .map { it.substringAfter(':').trim() }
      .filter { it.startsWith("http://", true) || it.startsWith("https://", true) }
      .toList()

    // Android includes a null key for the status line, even in a map typed as Map<String, ...>.
    fun applicationUrl(headers: Map<out String?, List<String>>): String? = headers.entries
      .firstOrNull { it.key.equals("Application-URL", ignoreCase = true) }
      ?.value?.lastOrNull()?.trim()?.ifBlank { null }

    private fun Element.text(tag: String) = getElementsByTagNameNS("*", tag).item(0)
      ?.textContent?.trim()?.ifBlank { null }

    /** Never follow an SSDP responder's redirects or control URLs to another machine. */
    fun parseDeviceDescription(xml: String, applicationUrl: String?, location: URL, host: InetAddress): CastDevice? {
      // Android's DocumentBuilderFactory lacks Xerces' disallow-doctype-decl feature.
      if (xml.contains("<!DOCTYPE", true)) return null
      val root = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }
        .newDocumentBuilder().parse(InputSource(StringReader(xml.removePrefix("\uFEFF")))).documentElement
      fun localUrl(base: URL, path: String?): URL? {
        if (path.isNullOrBlank()) return null
        return runCatching { URL(base, path) }.getOrNull()?.takeIf {
          it.protocol in listOf("http", "https") && it.userInfo == null && it.host == location.host
        }
      }
      val base = localUrl(location, root.text("URLBase")) ?: location
      val dial = localUrl(location, applicationUrl)?.toString()
      val services = root.getElementsByTagNameNS("*", "service")
      var transport: DlnaService? = null
      var rendering: DlnaService? = null
      for (index in 0 until services.length) {
        val element = services.item(index) as Element
        val type = element.text("serviceType") ?: continue
        val kind = type.substringBeforeLast(':')
        if (type.substringAfterLast(':').toIntOrNull() == null) continue
        val control = localUrl(base, element.text("controlURL")) ?: continue
        val scpd = localUrl(base, element.text("SCPDURL"))
        val service = DlnaService(type, control.toString(), scpd?.toString())
        when (kind) {
          "urn:schemas-upnp-org:service:AVTransport" -> transport = service
          "urn:schemas-upnp-org:service:RenderingControl" -> rendering = service
        }
      }
      if (dial == null && transport == null) return null
      return CastDevice(
        name = root.text("friendlyName") ?: root.text("modelName") ?: host.hostAddress.orEmpty(),
        host = host, dialAppsUrl = dial, dlna = transport?.let { DlnaEndpoints(it, rendering) },
        modelName = root.text("modelName").orEmpty(), manufacturer = root.text("manufacturer").orEmpty(),
      )
    }

    /** Explicit Cast connection for networks that filter multicast. No DNS or subnet sweep. */
    fun manual(address: String): CastDevice? {
      val ip = address.substringBefore(':')
      val port = address.substringAfter(':', "8009").toIntOrNull() ?: return null
      if (port !in 1..65535 || ip.split('.').let { parts ->
          parts.size != 4 || parts.any { it.length !in 1..3 || it.toIntOrNull() !in 0..255 || !it.all(Char::isDigit) }
        }) return null
      val host = InetAddress.getByName(ip)
      if (!host.isSiteLocalAddress && !host.isLinkLocalAddress) return null
      return CastDevice("Cast · $ip", host, castPort = port)
    }
  }

  private val main = Handler(Looper.getMainLooper())
  private val scanner = Executors.newSingleThreadScheduledExecutor()
  private val descriptions = Executors.newFixedThreadPool(3)
  private val devices = java.util.concurrent.ConcurrentHashMap<String, CastDevice>()
  private val serviceIds = mutableMapOf<String, String>()
  private val queue = ArrayDeque<NsdServiceInfo>()
  private var resolving: NsdServiceInfo? = null
  private val nsd = context.getSystemService(NsdManager::class.java)
  private val listeners = mutableListOf<NsdManager.DiscoveryListener>()
  private var multicastLock: WifiManager.MulticastLock? = null
  private var round: ScheduledFuture<*>? = null
  @Volatile private var generation = 0

  fun devices(): List<CastDevice> = devices.values.sortedBy { it.name.lowercase() }
  fun device(id: String): CastDevice? = devices[id]
  fun pictureAt(host: InetAddress) = devices["lan:${host.hostAddress}"]?.dlna?.takeIf { it.rendering != null }

  fun start() {
    stop()
    devices.clear()
    val scan = generation
    multicastLock = runCatching {
      context.getSystemService(WifiManager::class.java)?.createMulticastLock("pktube-discovery")
        ?.apply { setReferenceCounted(false); acquire() }
    }.getOrNull()
    round = scanner.scheduleWithFixedDelay({ ssdpRound(scan) }, 0, 7, TimeUnit.SECONDS)
    discover("_googlecast._tcp.", scan)
    discover("_pktubetv._tcp.", scan)
  }

  private fun discover(type: String, scan: Int) {
    val callback = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(type: String) = Unit
      override fun onStartDiscoveryFailed(type: String, code: Int) { Log.w(TAG, "NSD start: $code") }
      override fun onStopDiscoveryFailed(type: String, code: Int) = Unit
      override fun onDiscoveryStopped(type: String) = Unit
      override fun onServiceFound(info: NsdServiceInfo) {
        main.post {
          if (scan != generation) return@post
          queue.addLast(info)
          resolveNext(scan)
        }
      }
      override fun onServiceLost(info: NsdServiceInfo) {
        main.post {
          if (scan != generation) return@post
          queue.removeAll { it.serviceName == info.serviceName }
          val key = serviceIds.remove(info.serviceType + info.serviceName) ?: return@post
          val item = devices[key] ?: return@post
          if (item.dialAppsUrl != null || item.dlna != null) devices[key] = item.copy(castPort = null)
          else devices.remove(key)
        }
      }
    }
    listeners.add(callback)
    runCatching { nsd?.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, callback) }
      .onFailure { Log.w(TAG, "NSD unavailable", it) }
  }

  fun stop() {
    generation++
    round?.cancel(true)
    round = null
    for (listener in listeners) runCatching { nsd?.stopServiceDiscovery(listener) }
    listeners.clear()
    serviceIds.clear()
    queue.clear()
    resolving = null
    multicastLock?.let { if (it.isHeld) it.release() }
    multicastLock = null
    // Keep the last snapshot: the picker closes just before launching the selected device.
  }

  // One-shot resolves do not leak a ServiceInfoCallback per receiver. Older Android only
  // allows one outstanding resolve, so drain discoveries in order instead of dropping all but one.
  @Suppress("DEPRECATION")
  private fun resolveNext(scan: Int) {
    val manager = nsd ?: return
    if (resolving != null || queue.isEmpty()) return
    val service = queue.removeFirst()
    resolving = service
    fun finish(info: NsdServiceInfo?) {
      main.post {
        if (generation != scan || resolving !== service) return@post
        resolving = null
        if (info != null) {
          val hosts = if (Build.VERSION.SDK_INT >= 34) info.hostAddresses else listOfNotNull(info.host)
          val usable = hosts.filterNot { it.isLoopbackAddress || it.isAnyLocalAddress }
          val host = usable.firstOrNull { it is Inet4Address } ?: usable.firstOrNull { !it.isLinkLocalAddress } ?: usable.firstOrNull()
          if (host != null && info.port in 1..65535) {
            val device = if (service.serviceType.contains("_pktubetv.")) {
              if (info.port == PKTubeLink.PORT && host is Inet4Address && host.isSiteLocalAddress)
                CastDevice(service.serviceName, host, pkTv = true) else null
            } else CastDevice(friendlyName(info.attributes, service.serviceName.substringBeforeLast('.')), host, info.port,
              modelName = info.attributes["md"]?.toString(Charsets.UTF_8) ?: "Chromecast")
            if (device != null) {
              serviceIds[service.serviceType + service.serviceName] = device.id
              add(device)
            }
          }
        }
        resolveNext(scan)
      }
    }
    runCatching {
      manager.resolveService(service, object : NsdManager.ResolveListener {
        override fun onResolveFailed(info: NsdServiceInfo, code: Int) = finish(null)
        override fun onServiceResolved(info: NsdServiceInfo) = finish(info)
      })
    }.onFailure { finish(null) }
  }

  private fun add(device: CastDevice) {
    devices[device.id] = devices[device.id]?.merge(device) ?: device
  }

  private fun ssdpRound(scan: Int) {
    try {
      DatagramSocket().use { socket ->
        socket.soTimeout = 400
        val target = InetSocketAddress("239.255.255.250", 1900)
        val seen = mutableSetOf<String>()
        val buffer = ByteArray(4096)
        repeat(2) {
          if (scan != generation) return
          for (st in targets) {
            val query = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: $st\r\n\r\n"
            val data = query.toByteArray(Charsets.US_ASCII)
            socket.send(DatagramPacket(data, data.size, target))
          }
          val until = System.nanoTime() + 1_500_000_000L
          while (scan == generation && System.nanoTime() < until) {
            val packet = DatagramPacket(buffer, buffer.size)
            try { socket.receive(packet) } catch (_: SocketTimeoutException) { continue }
            val host = packet.address
            val response = String(buffer, 0, packet.length, Charsets.UTF_8)
            for (location in ssdpLocations(response)) {
              if (seen.size >= 64 || !seen.add(location)) continue
              descriptions.execute {
                if (scan != generation) return@execute
                val device = runCatching { fetchDescription(location, host) }.getOrNull() ?: return@execute
                main.post { if (scan == generation) add(device) }
              }
            }
          }
        }
      }
    } catch (error: Exception) {
      if (scan == generation) Log.w(TAG, "SSDP unavailable", error)
    }
  }

  private fun fetchDescription(location: String, host: InetAddress): CastDevice? {
    val url = URL(location)
    if (url.host != host.hostAddress || url.userInfo != null) return null
    val connection = url.openConnection() as HttpURLConnection
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 2_500
    connection.readTimeout = 2_500
    try {
      if (connection.responseCode !in 200..299) return null
      val appUrl = applicationUrl(connection.headerFields)
      val xml = connection.inputStream.bufferedReader().use { input ->
        val text = StringBuilder()
        val chunk = CharArray(4096)
        while (true) {
          val count = input.read(chunk)
          if (count < 0) break
          if (text.length + count > 256 * 1024) return null
          text.append(chunk, 0, count)
        }
        text.toString()
      }
      return parseDeviceDescription(xml, appUrl, url, host)
    } finally {
      connection.disconnect()
    }
  }
}
