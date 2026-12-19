package expo.modules.pkweb

import java.net.InetAddress
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import java.util.concurrent.CopyOnWriteArrayList
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DlnaClientTest {
  @Test
  fun signedUrlAndTitleSurviveBothLevelsOfXmlAndSeekFallsBackToAbsoluteTime() {
    val url = "http://192.168.1.2/video?a=123&sig=x%2By"
    val title = "<film> & \"été\""
    renderer(answer = { action, xml ->
      if (action == "Seek" && "REL_TIME" in xml) fault(710) else response(action)
    }) { client, calls ->
      assertTrue(client.load(url, "video/mp4", title, 3_723_500))
      val parser = DocumentBuilderFactory.newInstance().newDocumentBuilder()
      val soap = parser.parse(calls.first().xml.byteInputStream())
      assertEquals(url, soap.getElementsByTagName("CurrentURI").item(0).textContent)
      val didl = parser.parse(soap.getElementsByTagName("CurrentURIMetaData").item(0).textContent.byteInputStream())
      assertEquals(title, didl.getElementsByTagName("dc:title").item(0).textContent)
      assertEquals(url, didl.getElementsByTagName("res").item(0).textContent)
      assertTrue(calls.last().xml.contains("<Unit>ABS_TIME</Unit><Target>01:02:03</Target>"))
      assertTrue(client.control("pause", 0.0))
      client.stop()
      assertEquals(listOf("SetAVTransportURI", "Play", "Seek", "Seek", "Pause", "Stop"), calls.map { it.action })
    }
  }

  @Test
  fun pollsNamespacedPositionAndRespectsAdvertisedActionsAndDeviceScales() {
    val spec = """<scpd xmlns="urn:schemas-upnp-org:service-1-0"><actionList>
      <action><name>GetVolume</name></action><action><name>SetVolume</name></action>
      <action><name>GetMute</name></action><action><name>SetMute</name></action>
      <action><name>GetBrightness</name></action><action><name>SetBrightness</name></action>
      </actionList><serviceStateTable><stateVariable><name>Volume</name><allowedValueRange>
      <minimum>10</minimum><maximum>50</maximum><step>2</step></allowedValueRange></stateVariable>
      <stateVariable><name>Brightness</name><allowedValueRange><minimum>0</minimum><maximum>255</maximum>
      </allowedValueRange></stateVariable></serviceStateTable></scpd>"""
    renderer(spec, answer = { action, _ ->
      response(action, when (action) {
        "GetTransportInfo" -> "<u:CurrentTransportState>PLAYING</u:CurrentTransportState>"
        "GetPositionInfo" -> "<RelTime>NOT_IMPLEMENTED</RelTime><u:AbsTime>0:10:01.25</u:AbsTime><TrackDuration>101:00:00</TrackDuration>"
        "GetCurrentTransportActions" -> "<Actions>Pause, Stop</Actions>"
        "GetVolume" -> "<CurrentVolume>20</CurrentVolume>"
        "GetMute" -> "<CurrentMute>yes</CurrentMute>"
        "GetBrightness" -> "<CurrentBrightness>51</CurrentBrightness>"
        else -> ""
      })
    }) { client, calls ->
      val state = client.poll()!!
      assertTrue(state.playing)
      assertFalse(state.seekable)
      assertEquals(601_250L, state.positionMs)
      assertEquals(363_600_000L, state.durationMs)
      assertEquals(0.25, state.volume!!, 0.001)
      assertEquals(true, state.muted)
      assertEquals(0.2, state.brightness!!, 0.001)
      assertTrue(client.control("volume", 0.53))
      assertTrue(calls.last().xml.contains("<Channel>Master</Channel><DesiredVolume>32</DesiredVolume>"))
      assertTrue(client.control("mute", 0.0))
      assertTrue(calls.last().xml.contains("<Channel>Master</Channel><DesiredMute>0</DesiredMute>"))
      assertTrue(client.control("brightness", 1.5))
      assertFalse(calls.last().xml.contains("Channel"))
      assertTrue(calls.last().xml.contains("<DesiredBrightness>255</DesiredBrightness>"))
      assertEquals(false, client.poll()!!.muted)
      assertEquals(1, calls.count { it.action == "GetMute" })
    }
  }

  @Test
  fun unsupportedPictureControlStaysAbsentAndSoapFaultIsNotSuccessEvenOverHttp200() {
    renderer("<scpd><actionList><action><name>GetVolume</name></action><action><name>SetVolume</name></action></actionList></scpd>",
      answer = { action, _ ->
        when (action) {
          "GetTransportInfo" -> response(action, "<CurrentTransportState>TRANSITIONING</CurrentTransportState>")
          "GetVolume" -> response(action, "<CurrentVolume>42</CurrentVolume>")
          "SetVolume" -> fault(401, 200)
          else -> response(action)
        }
      }) { client, calls ->
      val state = client.poll()!!
      assertTrue(state.buffering)
      assertFalse(state.ended)
      assertNull(state.brightness)
      assertNull(state.muted)
      assertFalse(client.control("brightness", 0.5))
      assertFalse(calls.any { it.action.endsWith("Brightness") })
      assertFalse(client.control("volume", 0.2))
      assertNull(client.poll()!!.volume)
    }
  }

  @Test
  fun rejectsEntityDocumentsAndOversizedRepliesWithoutFollowingRedirects() {
    renderer(answer = { action, _ ->
      when (action) {
        "GetTransportInfo" -> Reply("<!DOCTYPE s:Envelope [<!ENTITY x 'PLAYING'>]>" +
          response(action, "<CurrentTransportState>&x;</CurrentTransportState>").xml)
        "Play" -> response(action, "<Padding>${"x".repeat(150_000)}</Padding>")
        else -> Reply("", 307)
      }
    }) { client, calls ->
      assertNull(client.poll())
      assertFalse(client.control("play", 0.0))
      assertFalse(client.control("pause", 0.0))
      assertEquals(listOf("GetTransportInfo", "Play", "Pause"), calls.map { it.action })
    }
  }

  private data class Call(val action: String, val xml: String)
  private data class Reply(val xml: String, val status: Int = 200)

  private fun envelope(body: String) =
    """<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>$body</s:Body></s:Envelope>"""

  private fun response(action: String, fields: String = "") =
    Reply(envelope("""<u:${action}Response xmlns:u="urn:renderer">$fields</u:${action}Response>"""))

  private fun fault(code: Int, status: Int = 500) = Reply(envelope(
    "<s:Fault><detail><UPnPError><errorCode>$code</errorCode></UPnPError></detail></s:Fault>"), status)

  private fun renderer(
    spec: String? = null,
    answer: (String, String) -> Reply,
    test: (DlnaClient, List<Call>) -> Unit,
  ) {
    val server = MockWebServer()
    val calls = CopyOnWriteArrayList<Call>()
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse {
        val action = request.getHeader("SOAPAction")?.trim('"')?.substringAfter('#') ?: "scpd"
        val body = request.body.readUtf8()
        calls.add(Call(action, body))
        val reply = if (request.path == "/spec") Reply(spec.orEmpty()) else answer(action, body)
        return MockResponse().setResponseCode(reply.status).setBody(reply.xml).apply {
          if (reply.status == 307) setHeader("Location", "/redirect")
        }
      }
    }
    server.start(InetAddress.getByName("127.0.0.1"), 0)
    try {
      val base = "http://127.0.0.1:${server.port}"
      val transport = DlnaService("urn:schemas-upnp-org:service:AVTransport:1", "$base/transport", null)
      val rendering = spec?.let { DlnaService("urn:schemas-upnp-org:service:RenderingControl:2", "$base/render", "$base/spec") }
      test(DlnaClient(DlnaEndpoints(transport, rendering)), calls)
    } finally {
      server.shutdown()
    }
  }
}
