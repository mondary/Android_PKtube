package expo.modules.pkweb

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.json.JSONObject

class CastProtoTest {
  @Test
  fun encodesFramesWithALengthPrefix() {
    val frame = CastProto.encode(CastProto.RECEIVER_NS, """{"type":"GET_STATUS"}""", destination = "receiver-0")
    val length = CastProto.frameLength(frame.copyOfRange(0, 4))
    assertEquals(frame.size - 4, length)
    assertTrue(frame.size > 4)
  }

  @Test
  fun decodesWhatItEncodes() {
    val payload = """{"type":"LAUNCH","appId":"233637DE","requestId":1}"""
    val frame = CastProto.encode(CastProto.RECEIVER_NS, payload, source = "sender-0", destination = "receiver-0")
    val message = CastProto.decode(frame.copyOfRange(4, frame.size))
    assertNotNull(message)
    assertEquals("sender-0", message!!.source)
    assertEquals("receiver-0", message.destination)
    assertEquals(CastProto.RECEIVER_NS, message.namespace)
    assertEquals(payload, message.payload)
  }

  @Test
  fun decodesAReceiverReplyBuiltByHand() {
    // A frame as receivers send it: protocol 0, "sender-0" destination, a Chinese payload of two bytes per char.
    val payload = """{"type":"RECEIVER_STATUS","requestId":7,"status":{"volume":{"level":0.5}}}"""
    val frame = CastProto.encode(CastProto.HEARTBEAT_NS, payload, source = "receiver-0", destination = "sender-0")
    val message = CastProto.decode(frame.copyOfRange(4, frame.size))
    assertEquals("receiver-0", message!!.source)
    assertEquals(payload, message.payload)
  }

  @Test
  fun rejectsTruncatedFrames() {
    val frame = CastProto.encode(CastProto.RECEIVER_NS, """{"type":"PING"}""")
    assertNull(CastProto.decode(frame.copyOfRange(4, frame.size - 3)))
    assertEquals(-1, CastProto.frameLength(byteArrayOf(0, 0)))
  }

  @Test
  fun jsonCarriesTheRequestId() {
    val json = JSONObject(CastProto.json("SEEK", 12, "currentTime" to 10.5, "resumeState" to "PLAYBACK_START"))
    assertEquals("SEEK", json.getString("type"))
    assertEquals(12, json.getInt("requestId"))
    assertEquals(10.5, json.getDouble("currentTime"), 0.0)
  }
}

class CastReceiverTest {
  @Test
  fun readsApplicationsAndVolumeFromAReceiverStatus() {
    val status = JSONObject(
      """{"type":"RECEIVER_STATUS","status":{"volume":{"level":0.4,"muted":true},"applications":[
        {"appId":"233637DE","displayName":"YouTube","transportId":"web-1","sessionId":"s1"},
        {"appId":"","transportId":""}]}}""",
    )
    val apps = CastReceiver.appsOf(status)
    assertEquals(1, apps.size)
    assertEquals("web-1", apps[0].transportId)
    assertEquals(0.4 to true, CastReceiver.volumeOf(status))
    assertNull(CastReceiver.volumeOf(null))
  }

  @Test
  fun fixedOutputIsNotAnAdjustableVolumeAndUnchangedRepliesAreNotSuccess() {
    val locked = JSONObject("""{"status":{"volume":{"level":1,"muted":false,"controlType":"FIXED"}}}""")
    assertNull(CastReceiver.volumeOf(locked))
    val volume = JSONObject("""{"level":0.6,"stepInterval":0.1,"muted":false}""")
    assertFalse(CastReceiver.volumeMatches(volume, null, true))
    assertFalse(CastReceiver.volumeMatches(volume, 0.3, null))
    assertTrue(CastReceiver.volumeMatches(volume, 0.58, false))
    assertFalse(CastReceiver.volumeMatches(JSONObject(), 0.5, null))
  }

  @Test
  fun readsTheMediaCommandsAReceiverAnnounces() {
    // What the Freebox Player POP's Default Media Receiver answered: pause, seek,
    // stream volume and mute.
    val status = JSONObject(
      """{"type":"MEDIA_STATUS","status":[{"playerState":"PLAYING","supportedMediaCommands":274447}]}""",
    )
    assertTrue(CastReceiver.supports(status, CastReceiver.COMMAND_PAUSE))
    assertTrue(CastReceiver.supports(status, CastReceiver.COMMAND_SEEK))
    assertTrue(CastReceiver.supports(status, CastReceiver.COMMAND_STREAM_VOLUME))
    assertTrue(CastReceiver.supports(status, CastReceiver.COMMAND_STREAM_MUTE))
    val likeOnly = JSONObject("""{"status":[{"supportedMediaCommands":16384}]}""")
    assertFalse(CastReceiver.supports(likeOnly, CastReceiver.COMMAND_SEEK))
    assertFalse(CastReceiver.supports(null, CastReceiver.COMMAND_SEEK))
  }

  @Test
  fun distinguishesAReplayWindowFromLiveWithoutSeeking() {
    assertEquals(120_250L..361_500L, CastReceiver.liveSeekRange(
      JSONObject("""{"liveSeekableRange":{"start":120.25,"end":361.5,"isMovingWindow":true}}"""),
    ))
    for (status in listOf(
      """{"currentTime":361.5}""",
      """{"liveSeekableRange":{"start":361,"end":361}}""",
      """{"liveSeekableRange":{"start":361}}""",
    )) {
      assertNull(CastReceiver.liveSeekRange(JSONObject(status)))
    }
  }

  @Test
  fun youTubeHasTwoIdsOnReceivers() {
    assertTrue(CastReceiver.sameApp(CastReceiver.YOUTUBE_APP_ID, CastReceiver.YOUTUBE_TV_APP_ID))
    assertTrue(CastReceiver.sameApp(CastReceiver.YOUTUBE_TV_APP_ID, CastReceiver.YOUTUBE_APP_ID))
    assertFalse(CastReceiver.sameApp(CastReceiver.YOUTUBE_APP_ID, CastReceiver.DEFAULT_MEDIA_APP_ID))
  }
}

class CastDiscoveryTest {
  @Test
  fun readsSsdpLocations() {
    val response = "HTTP/1.1 200 OK\r\nLOCATION: http://192.168.1.31:56790/dd.xml\r\nST: urn:dial-multiscreen-org:service:dial:1\r\nServer: Linux\r\n"
    assertEquals(listOf("http://192.168.1.31:56790/dd.xml"), CastDiscovery.ssdpLocations(response))
    assertTrue(CastDiscovery.ssdpLocations("HTTP/1.1 200 OK\r\nST: upnp:rootdevice\r\n").isEmpty())
  }

  @Test
  fun readsADialDeviceDescription() {
    val xml = """<?xml version="1.0"?><root xmlns="urn:schemas-upnp-org:device-1-0"><device>
      <deviceType>urn:schemas-upnp-org:device:tvdevice:1</deviceType><friendlyName>TV Salon</friendlyName>
      <manufacturer>Hisense</manufacturer><modelName>HE65A6900F</modelName></device></root>"""
    val device = CastDiscovery.parseDeviceDescription(xml, "http://192.168.1.31:56789/apps/",
      java.net.URL("http://192.168.1.31/dd.xml"), java.net.InetAddress.getByName("192.168.1.31"))!!
    assertEquals("TV Salon", device.name)
    assertEquals("Hisense", device.manufacturer)
    assertEquals("HE65A6900F", device.modelName)
    assertEquals("http://192.168.1.31:56789/apps/", device.dialAppsUrl)
  }

  @Test
  fun combinesFreeboxCastDialAndRendererInAnyOrderWithoutLosingTheSelection() {
    val host = java.net.InetAddress.getByName("192.168.1.31")
    val location = java.net.URL("http://192.168.1.31:49152/device/dd.xml")
    val xml = """<u:root xmlns:u="urn:schemas-upnp-org:device-1-0">
      <u:URLBase>http://192.168.1.31:5000/upnp/</u:URLBase><u:device><u:friendlyName>TV</u:friendlyName>
      <u:serviceList><u:service><u:serviceType>urn:schemas-upnp-org:service:AVTransport:2</u:serviceType>
      <u:controlURL>play</u:controlURL></u:service>
      <u:service><u:serviceType>urn:schemas-upnp-org:service:RenderingControl:1</u:serviceType>
      <u:controlURL>/render</u:controlURL><u:SCPDURL>spec.xml</u:SCPDURL></u:service></u:serviceList>
      </u:device></u:root>"""
    val renderer = CastDiscovery.parseDeviceDescription(xml, null, location, host)!!
    val cast = CastDevice("Freebox Player POP", host, 8009)
    val dial = CastDevice("TV", host, dialAppsUrl = "http://192.168.1.31/apps/")
    for (device in listOf(cast.merge(renderer).merge(dial), dial.merge(renderer).merge(cast), renderer.merge(cast).merge(dial))) {
      assertEquals(renderer.id, device.id)
      assertEquals("Freebox Player POP", device.name)
      assertEquals(8009, device.castPort)
      assertEquals(dial.dialAppsUrl, device.dialAppsUrl)
      assertEquals("http://192.168.1.31:5000/upnp/play", device.dlna!!.transport.controlUrl)
      assertEquals("http://192.168.1.31:5000/render", device.dlna.rendering!!.controlUrl)
      assertEquals("http://192.168.1.31:5000/upnp/spec.xml", device.dlna.rendering.scpdUrl)
    }
    assertNull(CastDiscovery.parseDeviceDescription(xml.replace(">play<", ">http://example.org/play<"), null, location, host))
    assertNull(CastDiscovery.parseDeviceDescription("<!DOCTYPE root>$xml", null, location, host))
    assertNull(CastDiscovery.parseDeviceDescription("<root/>", "http://example.org/apps/", location, host))
  }

  @Test
  fun castByIpAcceptsPrivateReceiversAndRejectsBadPortsAndPublicTargets() {
    assertEquals(8009, CastDiscovery.manual("192.168.0.4")?.castPort)
    assertEquals(8011, CastDiscovery.manual("10.0.2.2:8011")?.castPort)
    for (bad in listOf("127.0.0.1", "8.8.8.8", "192.168.0.2:0", "10.0.0.1:65536", "10.0.0.333", "tv.local")) {
      assertNull(CastDiscovery.manual(bad))
    }
  }

  @Test
  fun readsTheApplicationUrlHeaderWhateverItsCase() {
    val headers = mapOf(null to listOf("HTTP/1.1 200 OK"), "application-url" to listOf("http://192.168.1.50:8009/apps/"), "Server" to listOf("x"))
    assertEquals("http://192.168.1.50:8009/apps/", CastDiscovery.applicationUrl(headers))
    assertNull(CastDiscovery.applicationUrl(emptyMap()))
  }

  @Test
  fun namesACastDeviceFromItsAnnouncement() {
    val attributes = mapOf("fn" to "Freebox Player POP".toByteArray(), "md" to "Freebox Player POP".toByteArray())
    assertEquals("Freebox Player POP", CastDiscovery.friendlyName(attributes, "Freebox-Player-POP-b673"))
    assertEquals("Chromecast-b673", CastDiscovery.friendlyName(emptyMap(), "Chromecast-b673"))
  }
}

class DialClientTest {
  @Test
  fun readsRunningStateAndScreenId() {
    val running = DialClient.parseState(
      """<service xmlns="urn:dial-multiscreen-org:schemas:dial"><name>YouTube</name><state>running</state>
        <additionalData><screenId>820345c9acb38434</screenId></additionalData></service>""",
    )
    assertTrue(running.running)
    assertEquals("820345c9acb38434", running.screenId)
    val stopped = DialClient.parseState("""<service><name>YouTube</name><state>stopped</state></service>""")
    assertFalse(stopped.running)
    assertNull(stopped.screenId)
    val fireTv = DialClient.parseState("""<dial:state>running</dial:state><yt:screenId> fire-tv </yt:screenId>""")
    assertTrue(fireTv.running)
    assertEquals("fire-tv", fireTv.screenId)
  }

  @Test
  fun launchesPollsAndStopsYouTubeOnTheDialPaths() {
    val server = MockWebServer()
    val requests = mutableListOf<String>()
    var launched = false
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse {
        requests.add("${request.method} ${request.path} ${request.getHeader("User-Agent")?.substringBefore('/')}")
        return when {
          request.method == "POST" -> { launched = true; MockResponse().setResponseCode(201) }
          request.method == "DELETE" -> MockResponse()
          launched -> MockResponse().setBody("<service><state>running</state><screenId>tv-42</screenId></service>")
          else -> MockResponse().setBody("<service><state>stopped</state></service>")
        }
      }
    }
    server.start(java.net.InetAddress.getByName("127.0.0.1"), 0)
    try {
      val client = DialClient("http://127.0.0.1:${server.port}/apps/")
      assertFalse(client.state()!!.running)
      assertNull(client.state()!!.screenId)
      assertTrue(client.launch())
      assertTrue(client.state()!!.running)
      assertEquals("tv-42", client.state()!!.screenId)
      client.stop()
      assertEquals(
        listOf("GET /apps/YouTube", "GET /apps/YouTube", "POST /apps/YouTube", "GET /apps/YouTube", "GET /apps/YouTube", "DELETE /apps/YouTube/run")
          .map { "$it Mozilla" },
        requests,
      )
    } finally {
      server.shutdown()
    }
  }
}

class CastPositionTest {
  @Test
  fun speedTracksElapsedTimeWithoutMovingWhilePausedOrPassingTheEnd() {
    assertEquals(24_000L, PKCast.estimatePosition(20_000, 30_000, 2_000, 2.0, true))
    assertEquals(21_000L, PKCast.estimatePosition(20_000, 30_000, 2_000, 0.5, true))
    assertEquals(20_000L, PKCast.estimatePosition(20_000, 30_000, 2_000, 2.0, false))
    assertEquals(30_000L, PKCast.estimatePosition(29_000, 30_000, 2_000, 1.5, true))
    assertEquals(32_000L, PKCast.estimatePosition(29_000, 0, 2_000, 1.5, true))
  }
}
