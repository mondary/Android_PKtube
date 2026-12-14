package expo.modules.pkweb

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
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
  fun readsTheMediaCommandsAReceiverAnnounces() {
    // What the Freebox Player POP's Default Media Receiver answered: pause, seek,
    // stream volume, mute and playback rate.
    val status = JSONObject(
      """{"type":"MEDIA_STATUS","status":[{"playerState":"PLAYING","supportedMediaCommands":274447}]}""",
    )
    assertTrue(CastReceiver.supports(status, CastReceiver.COMMAND_PAUSE))
    assertTrue(CastReceiver.supports(status, CastReceiver.COMMAND_SEEK))
    assertTrue(CastReceiver.supports(status, CastReceiver.COMMAND_STREAM_VOLUME))
    assertTrue(CastReceiver.supports(status, CastReceiver.COMMAND_PLAYBACK_RATE))
    val likeOnly = JSONObject("""{"status":[{"supportedMediaCommands":16384}]}""")
    assertFalse(CastReceiver.supports(likeOnly, CastReceiver.COMMAND_PLAYBACK_RATE))
    val rateCapable = JSONObject(
      """{"type":"MEDIA_STATUS","status":[{"supportedMediaCommands":8192}]}""",
    )
    assertTrue(CastReceiver.supports(rateCapable, CastReceiver.COMMAND_PLAYBACK_RATE))
    assertFalse(CastReceiver.supports(null, CastReceiver.COMMAND_SEEK))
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
    val (name, manufacturer, model, application) =
      CastDiscovery.parseDeviceDescription(xml, "http://192.168.1.31:56789/apps/")
    assertEquals("TV Salon", name)
    assertEquals("Hisense", manufacturer)
    assertEquals("HE65A6900F", model)
    assertEquals("http://192.168.1.31:56789/apps/", application)
  }

  @Test
  fun readsTheApplicationUrlHeaderWhateverItsCase() {
    val headers = mapOf("application-url" to listOf("http://192.168.1.50:8009/apps/"), "Server" to listOf("x"))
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
  }
}
