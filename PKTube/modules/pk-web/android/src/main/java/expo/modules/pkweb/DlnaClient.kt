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
    if (!result.ok || !control("play", 0.0)) return false
    startingUntil = System.nanoTime() + 8_000_000_000L
    position = 0L
    duration = 0L
    seekAllowed = null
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
    val ready = playing || state == "PAUSED_PLAYBACK"
    if (ready) startingUntil = Long.MIN_VALUE
    val ended = error || (stopped && System.nanoTime() >= startingUntil)
    if (playing && pendingSeek > 0) {
      seek(pendingSeek)
      pendingSeek = 0
    }
    if (!ended) {
      val track = transport.call("GetPositionInfo").result
      position = timeMs(track?.text("RelTime")) ?: timeMs(track?.text("AbsTime")) ?: position
      duration = timeMs(track?.text("TrackDuration")) ?: duration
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
    return State(playing && !ended, !ended && (state == "TRANSITIONING" || stopped), position, duration,
      !ended && (seekAllowed ?: (duration > 0)), volume.value, mute.value?.let { it != 0.0 }, brightness.value, ended)
  }

  fun control(action: String, value: Double): Boolean {
    if (!value.isFinite()) return false
    return when (action) {
      "play" -> transport.call("Play", "<Speed>1</Speed>").ok
      "pause" -> transport.call("Pause").ok
      "seek" -> {
        pendingSeek = 0
        seek(value.toLong().coerceAtLeast(0)).ok
      }
      "volume" -> volume.set(value)
      "mute" -> mute.set(value)
      "brightness" -> brightness.set(value)
      else -> false
    }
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
    val reply = send("REL_TIME")
    return if (reply.error == 710) send("ABS_TIME") else reply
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
