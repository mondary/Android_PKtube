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
  fun keepsNativeFractionalSpeedAcrossPauseAndDoesNotResumeWhenSelectingWhilePaused() {
    var paused = false
    var speed = "1"
    val spec = """<scpd xmlns="urn:schemas-upnp-org:service-1-0"><serviceStateTable>
      <stateVariable><name>TransportPlaySpeed</name><allowedValueList><allowedValue>1</allowedValue>
      <allowedValue>1/2</allowedValue><allowedValue>3/2</allowedValue><allowedValue>2</allowedValue>
      <allowedValue>1/0</allowedValue><allowedValue>-2</allowedValue>
      </allowedValueList></stateVariable></serviceStateTable></scpd>"""
    renderer(transportSpec = spec, answer = { action, xml ->
      when (action) {
        "Play" -> {
          paused = false
          speed = xml.substringAfter("<Speed>").substringBefore("</Speed>")
          response(action)
        }
        "Pause" -> { paused = true; response(action) }
        "GetTransportInfo" -> response(action, "<CurrentTransportState>${if (paused) "PAUSED_PLAYBACK" else "PLAYING"}</CurrentTransportState><CurrentSpeed>$speed</CurrentSpeed>")
        "GetPositionInfo" -> response(action, "<RelTime>00:00:20</RelTime><TrackDuration>00:10:00</TrackDuration>")
        else -> response(action)
      }
    }) { client, calls ->
      client.poll()
      assertEquals(listOf(0.5, 1.0, 1.5, 2.0), client.rates)
      assertTrue(client.control("rate", 1.5))
      assertTrue(calls.last().xml.contains("<Speed>3/2</Speed>"))
      assertTrue(client.control("rate", 2.0))
      assertEquals(2.0, client.rate, 0.0)
      assertTrue(client.control("rate", 1.5))
      assertTrue(calls.last().xml.contains("<Speed>3/2</Speed>"))
      assertTrue(client.control("pause", 0.0))
      assertFalse(client.poll()!!.playing)
      val before = calls.size
      assertTrue(client.control("rate", 0.5))
      assertEquals(before, calls.size)
      assertTrue(client.control("play", 0.0))
      assertTrue(calls.last().xml.contains("<Speed>1/2</Speed>"))
      assertTrue(client.poll()!!.playing)
      assertEquals(0.5, client.rate, 0.0)
      assertFalse(client.control("rate", 1.25))
    }
  }

  @Test
  fun returnsARealSpeedRejectionAndHidesTimeNavigationWhenBothSeekModesFail() {
    renderer(answer = { action, _ ->
      when (action) {
        "GetTransportInfo" -> response(action, "<CurrentTransportState>PLAYING</CurrentTransportState><CurrentSpeed>1</CurrentSpeed>")
        "GetPositionInfo" -> response(action, "<RelTime>00:00:25</RelTime><TrackDuration>NOT_IMPLEMENTED</TrackDuration>")
        "GetMediaInfo" -> response(action, "<MediaDuration>00:12:34</MediaDuration>")
        "GetCurrentTransportActions" -> response(action, "<Actions>Play, Pause, Stop</Actions>")
        "Play" -> fault(717)
        "Seek" -> fault(710)
        else -> response(action)
      }
    }) { client, calls ->
      val state = client.poll()!!
      assertEquals(754_000L, state.durationMs)
      assertTrue(state.seekable)
      assertFalse(client.control("rate", 2.0))
      assertTrue(calls.last().xml.contains("<Speed>2</Speed>"))
      assertEquals(1.0, client.rate, 0.0)
      assertFalse(2.0 in client.rates)
      assertFalse(client.control("seek", 35_000.0))
      val seeks = calls.filter { it.action == "Seek" }
      assertEquals(2, seeks.size)
      assertTrue(seeks[0].xml.contains("<Unit>REL_TIME</Unit><Target>00:00:35</Target>"))
      assertTrue(seeks[1].xml.contains("<Unit>ABS_TIME</Unit><Target>00:00:35</Target>"))
      assertFalse(client.poll()!!.seekable)
      assertFalse(client.control("seek", 15_000.0))
      assertEquals(2, calls.count { it.action == "Seek" })
    }
  }

  @Test
  fun pollsNamespacedPositionAndRespectsAdvertisedActionsAndDeviceScales() {
    var brightness = 51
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
        "GetBrightness" -> "<CurrentBrightness>$brightness</CurrentBrightness>"
        "SetBrightness" -> { brightness = 255; "" }
        else -> ""
      })
    }) { client, calls ->
      val state = client.poll()!!
      assertTrue(state.playing)
      // Seek is missing from the action list, but the length is known: the buttons stay usable.
      assertTrue(state.seekable)
      assertEquals(601_250L, state.positionMs)
      assertEquals(363_600_000L, state.durationMs)
      assertEquals(0.25, state.volume!!, 0.001)
      assertEquals(true, state.muted)
      assertEquals(0.2, client.brightnessLevel!!, 0.001)
      assertTrue(client.control("volume", 0.53))
      assertTrue(calls.last().xml.contains("<Channel>Master</Channel><DesiredVolume>32</DesiredVolume>"))
      assertTrue(client.control("mute", 0.0))
      assertTrue(calls.last().xml.contains("<Channel>Master</Channel><DesiredMute>0</DesiredMute>"))
      assertTrue(client.control("brightness", 1.5))
      val set = calls.single { it.action == "SetBrightness" }
      assertFalse(set.xml.contains("Channel"))
      assertTrue(set.xml.contains("<DesiredBrightness>255</DesiredBrightness>"))
      assertEquals(1.0, client.brightnessLevel!!, 0.001)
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
      assertNull(client.brightnessLevel)
      assertNull(state.muted)
      assertFalse(client.control("brightness", 0.5))
      assertFalse(calls.any { it.action.endsWith("Brightness") })
      assertFalse(client.control("volume", 0.2))
      assertNull(client.poll()!!.volume)
    }
  }

  @Test
  fun soundSideChannelConfirmsTheMasterVolumeAndRejectsAnIgnoredMute() {
    var volume = 20
    renderer(renderingSpec("GetVolume", "SetVolume", "GetMute", "SetMute"), answer = { action, xml ->
      when (action) {
        "GetVolume" -> response(action, "<CurrentVolume>$volume</CurrentVolume>")
        "SetVolume" -> {
          volume = xml.substringAfter("<DesiredVolume>").substringBefore("<").toInt()
          response(action)
        }
        "GetMute" -> response(action, "<CurrentMute>0</CurrentMute>")
        "SetMute" -> response(action)
        else -> fault(401)
      }
    }) { client, calls ->
      client.pollSound()
      assertEquals(0.2, client.volumeLevel!!, 0.001)
      assertTrue(client.adjustSound("volume", 0.6))
      assertEquals(0.6, client.volumeLevel!!, 0.001)
      assertFalse(client.adjustSound("mute", 1.0))
      assertEquals(false, client.muted)
      assertTrue(calls.none { it.action.contains("Transport") })
    }
  }

  @Test
  fun pictureOnlyPollingAndIndexedZoomDoNotTouchPlaybackOrAudio() {
    val spec = renderingSpec(*transformActions, "GetVolume", "SetVolume", "GetMute", "SetMute",
      "GetBrightness", "SetBrightness")
    val options = """<friendlyName>Zoom</friendlyName>
      <allowedValueRange unit="px"><minimum>0</minimum><maximum>500</maximum></allowedValueRange>
      <allowedValueRange unit="pct"><minimum>80</minimum><maximum>200</maximum><step>20</step></allowedValueRange>
      <allowedValueList inactiveValue="None"><allowedValue>None</allowedValue><allowedValue>N/A</allowedValue>
        <allowedValue>FITWIDTH</allowedValue><allowedValue>FitHeight</allowedValue><allowedValue>WideFit</allowedValue>
      </allowedValueList>"""
    val expected = listOf("2" to "FitHeight", "1" to "160", "2" to "FITWIDTH")
    var writes = 0
    renderer(spec, answer = { action, _ ->
      when (action) {
        "GetBrightness" -> response(action, "<CurrentBrightness>40</CurrentBrightness>")
        "GetAllowedTransforms" -> allowedZoom(options)
        "GetTransforms" -> currentZoom(when (writes) {
          1 -> """<value index="2">FitHeight</value><value index="1">140</value>"""
          2 -> """<value index="1">160</value><value index="2">N/A</value>"""
          else -> """<value index="1">120</value><value index="2">FITWIDTH</value>"""
        })
        "SetTransforms" -> { writes++; response(action) }
        else -> fault(401)
      }
    }) { client, calls ->
      client.pollPicture()
      client.pollPicture()
      assertEquals(listOf("scpd", "GetBrightness", "GetAllowedTransforms", "GetTransforms"), calls.map { it.action })
      assertEquals(0.4, client.brightnessLevel!!, 0.001)
      assertEquals(listOf(-1, -2, 100, 120, 140, 160, 180, 200), client.zoomLevels)
      assertEquals(-1, client.zoomLevel)
      assertFalse(client.control("zoom", 150.0))
      assertFalse(client.control("zoom", 160.5))
      assertTrue(client.control("zoom", -2.0))
      assertEquals(-2, client.zoomLevel)
      assertTrue(client.control("zoom", 160.0))
      assertEquals(160, client.zoomLevel)
      assertTrue(client.control("zoom", -1.0))
      assertEquals(-1, client.zoomLevel)
      assertEquals(List(3) { listOf("SetTransforms", "GetTransforms") }.flatten(), calls.drop(4).map { it.action })

      val parser = DocumentBuilderFactory.newInstance().apply { isNamespaceAware = true }.newDocumentBuilder()
      val actual = calls.filter { it.action == "SetTransforms" }.map { call ->
        val soap = parser.parse(call.xml.byteInputStream())
        val action = soap.getElementsByTagNameNS("urn:schemas-upnp-org:service:RenderingControl:3", "SetTransforms")
        assertEquals(1, action.length)
        assertEquals("0", soap.getElementsByTagName("InstanceID").item(0).textContent)
        val text = soap.getElementsByTagName("DesiredTransformValues").item(0).textContent
        val root = parser.parse(text.byteInputStream()).documentElement
        assertEquals("TransformSettings", root.localName)
        assertEquals("urn:schemas-upnp-org:av:TransformSettings", root.namespaceURI)
        val transforms = root.getElementsByTagName("transform")
        assertEquals(1, transforms.length)
        assertEquals("Zoom", transforms.item(0).attributes.getNamedItem("name").nodeValue)
        val value = root.getElementsByTagName("value").item(0)
        value.attributes.getNamedItem("index").nodeValue to value.textContent
      }
      assertEquals(expected, actual)
    }
  }

  @Test
  fun discretePercentagesAndPresetResetAreOfferedOnlyAsAdvertisedAndChangesRequireReadback() {
    val options = """<allowedValueList><allowedValue>nOnE</allowedValue><allowedValue>fitHeight</allowedValue></allowedValueList>
      <allowedValueList unit="pct"><allowedValue>90</allowedValue><allowedValue>125.0</allowedValue>
      <allowedValue>180</allowedValue><allowedValue>450</allowedValue></allowedValueList>"""
    renderer(renderingSpec(*transformActions, "GetBrightness", "SetBrightness"), answer = { action, _ ->
      when (action) {
        "GetAllowedTransforms" -> allowedZoom(options)
        "GetTransforms" -> currentZoom("<value>nOnE</value>")
        "GetBrightness" -> response(action, "<CurrentBrightness>20</CurrentBrightness>")
        else -> response(action)
      }
    }) { client, calls ->
      client.pollPicture()
      assertEquals(listOf(-2, 100, 125, 180), client.zoomLevels)
      assertEquals(100, client.zoomLevel)
      assertFalse(client.control("zoom", -1.0))
      assertFalse(client.control("zoom", 150.0))
      assertFalse(client.control("zoom", 125.0))
      assertTrue(calls.single { it.action == "SetTransforms" }.xml.contains("&gt;125.0&lt;"))
      assertEquals(100, client.zoomLevel)
      assertFalse(client.control("brightness", 0.9))
      assertEquals(0.2, client.brightnessLevel!!, 0.001)
    }
  }

  @Test
  fun boundsExtremePercentRangesAndDisablesInvalidSoapActions() {
    renderer(renderingSpec(*transformActions), answer = { action, _ ->
      when (action) {
        "GetAllowedTransforms" -> allowedZoom("""<allowedValueRange unit="pct">
          <minimum>0</minimum><maximum>2147483647</maximum></allowedValueRange>""")
        "GetTransforms" -> currentZoom("<value>173</value>")
        else -> fault(401, 200)
      }
    }) { client, calls ->
      client.pollPicture()
      assertTrue(client.zoomLevels.size <= 12)
      assertTrue(client.zoomLevels.all { it in 100..400 })
      assertTrue(client.zoomLevels.containsAll(listOf(100, 173, 400)))
      assertFalse(client.control("zoom", 400.0))
      assertNull(client.zoomLevel)
      assertTrue(client.zoomLevels.isEmpty())
      assertFalse(client.control("zoom", 100.0))
      assertEquals(1, calls.count { it.action == "SetTransforms" })
    }
  }

  @Test
  fun pictureControlsDoNotProbeMissingOrReadOnlyTransformActions() {
    for (spec in listOf(null, renderingSpec(), renderingSpec("GetBrightness", "GetAllowedTransforms", "GetTransforms"),
      renderingSpec("GetVolume", "SetVolume", "SetTransforms", "GetTransforms"))) {
      renderer(spec, answer = { action, _ -> response(action) }) { client, calls ->
        client.pollPicture()
        assertNull(client.brightnessLevel)
        assertNull(client.zoomLevel)
        assertTrue(client.zoomLevels.isEmpty())
        assertFalse(client.control("zoom", 100.0))
        assertFalse(client.control("brightness", 1.0))
        assertTrue(calls.all { it.action == "scpd" })
      }
    }
  }

  @Test
  fun playbackPollUsesTheSamePictureStateAndRequiresReadableCurrentZoom() {
    val options = """<allowedValueRange unit="pct"><minimum>100</minimum><maximum>200</maximum><step>50</step></allowedValueRange>
      <allowedValueList><allowedValue>None</allowedValue><allowedValue>FitWidth</allowedValue></allowedValueList>"""
    for (readable in listOf(true, false)) {
      renderer(renderingSpec(*transformActions), answer = { action, _ ->
        when (action) {
          "GetTransportInfo" -> response(action, "<CurrentTransportState>PLAYING</CurrentTransportState>")
          "GetPositionInfo" -> response(action, "<TrackDuration>00:05:00</TrackDuration>")
          "GetAllowedTransforms" -> allowedZoom(options)
          "GetTransforms" -> if (readable) currentZoom("""<value index="1">None</value>""") else fault(401)
          else -> response(action)
        }
      }) { client, calls ->
        assertTrue(client.poll()!!.playing)
        client.pollPicture()
        assertEquals(1, calls.count { it.action == "GetTransforms" })
        if (readable) {
          assertEquals(100, client.zoomLevel)
          assertEquals(listOf(-1, 100, 150, 200), client.zoomLevels)
        } else {
          assertNull(client.zoomLevel)
          assertTrue(client.zoomLevels.isEmpty())
          assertFalse(client.control("zoom", 150.0))
        }
      }
    }
  }

  @Test
  fun invalidOrUnsafeAllowedTransformsNeverLeadToReadsOrWrites() {
    val bad = """<allowedValueRange unit="pct"><minimum>0</minimum><maximum>400</maximum><step>0</step></allowedValueRange>
      <allowedValueList unit="px"><allowedValue>150</allowedValue></allowedValueList>"""
    for (reply in listOf(allowedZoom(bad), fault(401), allowedZoom(
      """<allowedValueList unit="pct"><allowedValue>&x;</allowedValue></allowedValueList>""",
      """<!DOCTYPE TransformList [<!ENTITY x "100">]>"""))) {
      renderer(renderingSpec(*transformActions), answer = { _, _ -> reply }) { client, calls ->
        client.pollPicture()
        assertNull(client.zoomLevel)
        assertTrue(client.zoomLevels.isEmpty())
        assertFalse(client.control("zoom", 100.0))
        assertEquals(listOf("scpd", "GetAllowedTransforms"), calls.map { it.action })
      }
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

  private val transformActions = arrayOf("GetAllowedTransforms", "GetTransforms", "SetTransforms")

  private fun renderingSpec(vararg actions: String) = actions.joinToString("", "<scpd><actionList>", "</actionList></scpd>") {
    "<action><name>$it</name></action>"
  }

  private fun allowedZoom(options: String, prefix: String = ""): Reply {
    val xml = """$prefix<TransformList xmlns="urn:schemas-upnp-org:av:AllowedTransformSettings">
      <transform name="Zoom" shared="1">$options</transform></TransformList>"""
    val escaped = xml.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    return response("GetAllowedTransforms", "<CurrentAllowedTransformSettings>$escaped</CurrentAllowedTransformSettings>")
  }

  private fun currentZoom(values: String) = response("GetTransforms",
    """<CurrentTransformValues><![CDATA[<TransformSettings xmlns="urn:schemas-upnp-org:av:TransformSettings">
    <transform name="Zoom">$values</transform></TransformSettings>]]></CurrentTransformValues>""")

  private fun fault(code: Int, status: Int = 500) = Reply(envelope(
    "<s:Fault><detail><UPnPError><errorCode>$code</errorCode></UPnPError></detail></s:Fault>"), status)

  private fun renderer(
    spec: String? = null,
    transportSpec: String? = null,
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
        val reply = when (request.path) {
          "/spec" -> Reply(spec.orEmpty())
          "/transport-spec" -> Reply(transportSpec.orEmpty())
          else -> answer(action, body)
        }
        return MockResponse().setResponseCode(reply.status).setBody(reply.xml).apply {
          if (reply.status == 307) setHeader("Location", "/redirect")
        }
      }
    }
    server.start(InetAddress.getByName("127.0.0.1"), 0)
    try {
      val base = "http://127.0.0.1:${server.port}"
      val transport = DlnaService("urn:schemas-upnp-org:service:AVTransport:1", "$base/transport",
        transportSpec?.let { "$base/transport-spec" })
      val rendering = spec?.let { DlnaService("urn:schemas-upnp-org:service:RenderingControl:3", "$base/render", "$base/spec") }
      test(DlnaClient(DlnaEndpoints(transport, rendering)), calls)
    } finally {
      server.shutdown()
    }
  }
}
