package expo.modules.pkweb

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.StringReader
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import javax.xml.parsers.DocumentBuilderFactory
import kotlin.math.roundToInt
import org.w3c.dom.Element
import org.xml.sax.InputSource
import org.xml.sax.SAXException

internal data class DlnaService(val type: String, val controlUrl: String, val scpdUrl: String?)
internal data class DlnaEndpoints(val transport: DlnaService, val rendering: DlnaService?)

/** One AVTransport instance, driven serially by the cast worker. */
internal class DlnaClient(private val endpoints: DlnaEndpoints) {
  data class State(
    val playing: Boolean,
    val buffering: Boolean,
    val positionMs: Long,
    val durationMs: Long,
    val seekable: Boolean,
    val volume: Double?,
    val muted: Boolean?,
    val brightness: Double?,
    val ended: Boolean,
  )

  private val transport = endpoints.transport
  private var startingUntil = Long.MIN_VALUE
  private var pendingSeek = 0L
  private var seekAllowed: Boolean? = null
  private var position = 0L
  private var duration = 0L
  private var refreshAt = Long.MIN_VALUE
  private var supportsActions = true
  private val volume = Setting("Volume")
  private val mute = Setting("Mute")
  private val brightness = Setting("Brightness")
  private var speedTokens: MutableMap<Double, String>? = null
  private var timeSeekUnavailable = false
  private var readMediaDuration = false
  private var paused = false
  var rate = 1.0
    private set
  var rates: List<Double> = listOf(1.0)
    private set

  fun load(url: String, mime: String, title: String, positionMs: Long): Boolean {
    if (!url.startsWith("http://", true) && !url.startsWith("https://", true)) return false
    val uri = escape(url)
    val kind = if (mime.startsWith("audio/")) "audioItem.musicTrack" else "videoItem"
    val metadata = """<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">""" +
      """<item id="0" parentID="-1" restricted="1"><dc:title>${escape(title)}</dc:title>""" +
      "<upnp:class>object.item.$kind</upnp:class>" +
      """<res protocolInfo="http-get:*:${escape(mime)}:*">$uri</res></item></DIDL-Lite>"""
    // DIDL is itself the text of CurrentURIMetaData, not a subtree of the SOAP envelope.
    fun setUri(data: String) = transport.call("SetAVTransportURI",
      "<CurrentURI>$uri</CurrentURI><CurrentURIMetaData>$data</CurrentURIMetaData>")
    val data = escape(metadata)
    var result = setUri(data)
    if (result.error == 701) { // Some renderers only accept a new URI while stopped.
      stop()
      result = setUri(data)
    }
    when (result.error) {
      402, 501, 714, 716 -> result = setUri("")
    }
    if (!result.ok || !play(1.0, "1")) return false
    startingUntil = System.nanoTime() + 8_000_000_000L
    position = 0L
    duration = 0L
    seekAllowed = null
    timeSeekUnavailable = false
    readMediaDuration = false
    // Seek is optional, and can be temporarily unavailable while the TV opens the resource.
    pendingSeek = 0
    if (positionMs > 0) {
      when (seek(positionMs).error) {
        701, 711 -> pendingSeek = positionMs
      }
    }
    return true
  }

  fun poll(): State? {
    val info = transport.call("GetTransportInfo").result ?: return null
    val state = info.text("CurrentTransportState")?.uppercase() ?: return null
    val playing = state == "PLAYING"
    val stopped = state == "STOPPED" || state == "NO_MEDIA_PRESENT"
    val error = info.text("CurrentTransportStatus") == "ERROR_OCCURRED"
    paused = state == "PAUSED_PLAYBACK"
    val ready = playing || paused
    if (ready) startingUntil = Long.MIN_VALUE
    if (playing) speedOf(info.text("CurrentSpeed"))?.let { rate = it }
    val ended = error || (stopped && System.nanoTime() >= startingUntil)
    if (playing && pendingSeek > 0) {
      seek(pendingSeek)
      pendingSeek = 0
    }
    var hasPosition = false
    if (!ended) {
      val track = transport.call("GetPositionInfo").result
      val time = timeMs(track?.text("RelTime")) ?: timeMs(track?.text("AbsTime"))
      hasPosition = time != null
      if (time != null) position = time
      timeMs(track?.text("TrackDuration"))?.takeIf { it > 0 }?.let { duration = it }
      if (ready && duration == 0L && !readMediaDuration) {
        readMediaDuration = true
        duration = timeMs(transport.call("GetMediaInfo").result?.text("MediaDuration")) ?: 0L
      }
      if (ready && speedTokens == null) loadSpeeds()
      if (System.nanoTime() >= refreshAt) {
        if (ready && supportsActions) {
          val reply = transport.call("GetCurrentTransportActions")
          if (reply.error == 401) supportsActions = false
          reply.result?.text("Actions")?.let { actions ->
            seekAllowed = actions.split(',').any { it.trim().equals("Seek", true) }
          }
        }
        volume.read()
        mute.read()
        brightness.read()
        refreshAt = System.nanoTime() + 6_000_000_000L
      }
    }
    // Some renderers omit Seek from their action list even for on-demand media.
    val seekable = ready && !ended && !timeSeekUnavailable &&
      (duration > 0 || seekAllowed == true || (seekAllowed == null && hasPosition))
    return State(playing && !ended, !ended && (state == "TRANSITIONING" || stopped), position, duration,
      seekable, volume.value, mute.value?.let { it != 0.0 }, brightness.value, ended)
  }

  fun control(action: String, value: Double): Boolean {
    if (!value.isFinite()) return false
    return when (action) {
      "play" -> play(rate, speedTokens?.get(rate) ?: "1")
      "pause" -> transport.call("Pause").ok.also { if (it) paused = true }
      "seek" -> {
        pendingSeek = 0
        !timeSeekUnavailable && seek(value.toLong().coerceIn(0, duration.takeIf { it > 0 } ?: Long.MAX_VALUE)).ok
      }
      "volume" -> volume.set(value)
      "mute" -> mute.set(value)
      "brightness" -> brightness.set(value)
      "rate" -> {
        val token = speedTokens?.get(value) ?: return false
        if (paused) {
          // UPnP changes speed through Play. Defer it while paused instead of starting the video.
          rate = value
          true
        } else play(value, token)
      }
      else -> false
    }
  }

  private fun loadSpeeds() {
    val allowed = transport.scpdUrl?.let { request(it).result }?.child("serviceStateTable")
      ?.children("stateVariable")?.firstOrNull { it.text("name") == "TransportPlaySpeed" }
      ?.child("allowedValueList")
    val tokens = if (allowed == null) COMMON_SPEEDS.toMutableMap() else mutableMapOf(1.0 to "1").apply {
      for (node in allowed.children("allowedValue")) {
        val token = node.textContent.trim()
        speedOf(token)?.let { put(it, token) }
      }
    }
    speedTokens = tokens
    rates = tokens.keys.sorted()
  }

  private fun play(value: Double, token: String): Boolean {
    val reply = transport.call("Play", "<Speed>${escape(token)}</Speed>")
    if (reply.ok) {
      rate = value
      paused = false
    } else if (reply.error == 717 && value != 1.0) {
      speedTokens?.let {
        it.remove(value)
        rates = it.keys.sorted()
      }
      if (rate == value) rate = 1.0
    }
    return reply.ok
  }

  fun stop() {
    startingUntil = Long.MIN_VALUE
    pendingSeek = 0
    transport.call("Stop")
  }

  private fun seek(ms: Long): Reply {
    val s = ms / 1_000
    val target = String.format(Locale.US, "%02d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
    fun send(unit: String) = transport.call("Seek", "<Unit>$unit</Unit><Target>$target</Target>")
    val relative = send("REL_TIME")
    val reply = if (relative.error == 710) send("ABS_TIME") else relative
    if (reply.error == 401 || reply.error == 710) timeSeekUnavailable = true
    return reply
  }

  // RenderingControl's service description lists optional actions and device-specific scales.
  private val spec by lazy(LazyThreadSafetyMode.NONE) { endpoints.rendering?.scpdUrl?.let { request(it).result } }
  private val actions by lazy(LazyThreadSafetyMode.NONE) {
    spec?.child("actionList")?.children("action")?.mapNotNull { it.text("name") }?.toSet().orEmpty()
  }

  private class Scale(val min: Int = 0, val max: Int = 100, val step: Int = 1) {
    fun level(raw: Int) = (raw.coerceIn(min, max) - min).toDouble() / (max - min)
    fun raw(level: Double) = min + (level.coerceIn(0.0, 1.0) * (max - min) / step).roundToInt() * step
  }

  private inner class Setting(private val name: String) {
    private val channel = if (name == "Brightness") "" else "<Channel>Master</Channel>"
    private val scale by lazy(LazyThreadSafetyMode.NONE) {
      if (name == "Mute") return@lazy Scale(max = 1)
      val range = spec?.child("serviceStateTable")?.children("stateVariable")
        ?.firstOrNull { it.text("name") == name }?.child("allowedValueRange")
      val min = range?.text("minimum")?.toIntOrNull() ?: 0
      val max = range?.text("maximum")?.toIntOrNull() ?: 100
      val step = range?.text("step")?.toIntOrNull() ?: 1
      if (min !in 0 until max || max > 65535) Scale()
      else Scale(min, max, step.takeIf { it > 0 && (max - min) % it == 0 } ?: 1)
    }
    private var unsupported = false
    var value: Double? = null

    private fun send(verb: String, args: String = ""): Element? {
      val service = endpoints.rendering ?: return null
      if (unsupported || (actions.isNotEmpty() && ("Get$name" !in actions || "Set$name" !in actions))) return null
      val reply = service.call("$verb$name", channel + args)
      if (reply.error == 401) {
        unsupported = true
        value = null
      }
      return reply.result
    }

    fun read() {
      val raw = send("Get")?.text("Current$name") ?: return
      val number = when (raw.lowercase()) {
        "true", "yes" -> 1
        "false", "no" -> 0
        else -> raw.toIntOrNull() ?: return
      }
      value = scale.level(number)
    }

    fun set(level: Double): Boolean {
      val number = scale.raw(level)
      send("Set", "<Desired$name>$number</Desired$name>") ?: return false
      value = scale.level(number)
      return true
    }
  }

  private data class Reply(val result: Element? = null, val error: Int? = null) {
    val ok get() = result != null
  }

  private fun DlnaService.call(action: String, args: String = ""): Reply {
    val body = """<?xml version="1.0" encoding="utf-8"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body>""" +
      """<u:$action xmlns:u="${escape(type)}"><InstanceID>0</InstanceID>$args</u:$action></s:Body></s:Envelope>"""
    return request(controlUrl, "$type#$action", body)
  }

  private val parser = DocumentBuilderFactory.newInstance().apply {
    isNamespaceAware = true
    isExpandEntityReferences = false
  }.newDocumentBuilder().apply {
    setEntityResolver { _, _ -> throw SAXException("External entities are not permitted") }
  }
  private val buffer = ByteArray(4096)

  private fun request(url: String, action: String? = null, body: String? = null): Reply {
    var http: HttpURLConnection? = null
    try {
      http = URL(url).openConnection() as HttpURLConnection
      http.instanceFollowRedirects = false
      http.connectTimeout = 2_000
      http.readTimeout = 3_000
      if (body != null) {
        http.requestMethod = "POST"
        http.doOutput = true
        http.setRequestProperty("SOAPAction", "\"$action\"")
        http.setRequestProperty("Content-Type", "text/xml; charset=\"utf-8\"")
        val data = body.toByteArray()
        http.setFixedLengthStreamingMode(data.size)
        http.outputStream.use { it.write(data) }
      }
      val ok = http.responseCode in 200..299
      val input = if (ok) http.inputStream else http.errorStream ?: return Reply()
      val bytes = ByteArrayOutputStream()
      val deadline = System.nanoTime() + 4_000_000_000L
      input.use {
        while (true) {
          val count = it.read(buffer)
          if (count < 0) break
          if (bytes.size() + count > 128 * 1024 || System.nanoTime() > deadline) return Reply()
          bytes.write(buffer, 0, count)
        }
      }
      // UPnP is UTF-8. Parse that same character stream, never an XML-selected encoding.
      val xml = bytes.toString("UTF-8").removePrefix("\uFEFF")
      if (xml.contains("<!DOCTYPE", true) || xml.contains("<!ENTITY", true)) return Reply()
      val root = parser.parse(InputSource(StringReader(xml))).documentElement
      if (action == null) return Reply(root.takeIf { ok && it.localName == "scpd" })
      if (root.localName != "Envelope") return Reply()
      val soap = root.child("Body") ?: return Reply()
      val fault = soap.child("Fault")
      if (!ok || fault != null) return Reply(error = fault?.child("detail")?.child("UPnPError")?.text("errorCode")?.toIntOrNull())
      return Reply(soap.child(action.substringAfter('#') + "Response"))
    } catch (_: IOException) {
      return Reply()
    } catch (_: SAXException) {
      return Reply()
    } catch (_: SecurityException) {
      return Reply()
    } finally {
      http?.disconnect()
    }
  }

  private companion object {
    // AVTransport represents speeds as fractions (decimal strings also occur).
    val COMMON_SPEEDS = mapOf(0.5 to "1/2", 1.0 to "1", 1.25 to "5/4", 1.5 to "3/2", 1.75 to "7/4", 2.0 to "2")

    fun speedOf(value: String?): Double? {
      if (value == null) return null
      val numerator = value.substringBefore('/').toDoubleOrNull() ?: return null
      val denominator = value.substringAfter('/', "1").toDoubleOrNull() ?: return null
      return (numerator / denominator).takeIf { it > 0 && it.isFinite() }
    }

    val clock = Regex("""(\d{1,9}):([0-5]\d):([0-5]\d)(?:\.(\d+))?""")
    fun timeMs(value: String?): Long? {
      val (h, m, s, fraction) = clock.matchEntire(value ?: return null)?.destructured ?: return null
      return ((h.toLong() * 60 + m.toInt()) * 60 + s.toInt()) * 1000 + fraction.take(3).padEnd(3, '0').toInt()
    }

    fun escape(value: String) = buildString(value.length) {
      for (c in value) when (c) {
        '&' -> append("&amp;")
        '<' -> append("&lt;")
        '>' -> append("&gt;")
        '"' -> append("&quot;")
        '\'' -> append("&apos;")
        '\t', '\n', '\r', in ' '..'\uFFFD' -> append(c)
      }
    }

    fun Element.children(name: String) = generateSequence(firstChild) { it.nextSibling }
      .filterIsInstance<Element>().filter { it.localName == name }
    fun Element.child(name: String) = children(name).firstOrNull()
    fun Element.text(name: String) = child(name)?.textContent?.trim()
  }
}
