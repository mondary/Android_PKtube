package expo.modules.pkweb

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class YouTubeLoungeTest {
  @Test
  fun parsesScreenIdFromMdxStatus() {
    val msg = """{"type":"mdxSessionStatus","data":{"screenId":"820345c9acb38434","deviceId":"abc-123"}}"""
    assertEquals("820345c9acb38434", YouTubeLounge.parseScreenId(msg))
  }

  @Test
  fun ignoresNullEmptyOrUnrelatedMdxMessages() {
    assertNull(YouTubeLounge.parseScreenId("""{"type":"mdxSessionStatus","data":{"screenId":null}}"""))
    assertNull(YouTubeLounge.parseScreenId("""{"type":"mdxSessionStatus","data":{"screenId":""}}"""))
    assertNull(YouTubeLounge.parseScreenId("""{"type":"other","data":{"screenId":"123456"}}"""))
  }

  @Test
  fun parsesLoungeTokenAndExpiration() {
    val body = """{"screens":[{"screenId":"abc","loungeToken":"AB-_RlBfuN9b","expiration":1798374957158}]}"""
    assertEquals("AB-_RlBfuN9b" to 1798374957158L, YouTubeLounge.parseLoungeToken(body))
    assertNull(YouTubeLounge.parseLoungeToken("""{"screens":[]}"""))
  }

  @Test
  fun parsesBrowserChannelBindSession() {
    val body = """
      669
      [[0,["c","778A4CED5F7AAEA2","",8]]
      ,[1,["S","5S24NC7UBhqtpp0VrufgStBRXSM9-xucYxsSith4b4k"]]
      ]
    """.trimIndent()
    assertEquals(
      "778A4CED5F7AAEA2" to "5S24NC7UBhqtpp0VrufgStBRXSM9-xucYxsSith4b4k",
      YouTubeLounge.parseBindSession(body),
    )
    assertNull(YouTubeLounge.parseBindSession("8\n[0,-1,0]"))
  }

  @Test
  fun buildsSetPlaylistFormForSingleVideoAndPlaylist() {
    val single = YouTubeLounge.buildSetPlaylistForm("dQw4w9WgXcQ", 42.9)
    assertTrue(single.contains("count=1"))
    assertTrue(single.contains("req0__sc=setPlaylist"))
    assertTrue(single.contains("req0_videoId=dQw4w9WgXcQ"))
    assertTrue(single.contains("req0_videoIds=dQw4w9WgXcQ"))
    assertTrue(single.contains("req0_currentIndex=0"))
    assertTrue(single.contains("req0_currentTime=42"))
    assertFalse(single.contains("req0_listId="))

    val playlist = YouTubeLounge.buildSetPlaylistForm("dQw4w9WgXcQ", -5.0, "PL123")
    assertTrue(playlist.contains("req0_currentIndex=-1"))
    assertTrue(playlist.contains("req0_currentTime=0"))
    assertTrue(playlist.contains("req0_listId=PL123"))
  }

  @Test
  fun buildsPlaybackCommandsWithExpectedFieldNames() {
    assertEquals("count=1&req0__sc=pause", YouTubeLounge.buildCommandForm("pause"))
    assertEquals(
      "count=1&req0__sc=seekTo&req0_newTime=123",
      YouTubeLounge.buildCommandForm("seekTo", mapOf("newTime" to "123")),
    )
  }

  @Test
  fun validatesVideoIds() {
    assertTrue(YouTubeLounge.isValidVideoId("dQw4w9WgXcQ"))
    assertFalse(YouTubeLounge.isValidVideoId(""))
    assertFalse(YouTubeLounge.isValidVideoId("https://youtube.com/watch?v=dQw4w9WgXcQ"))
  }

  @Test
  fun readsNowPlayingFromABindReply() {
    val body = """[[0,["c","SID"]],[1,["S","GS"]],[2,["nowPlaying",{"videoId":"dQw4w9WgXcQ","currentTime":42.5,"state":"playing"}]],
      [3,["playlistModified",{"videoIds":"a,b"}]]]"""
    val state = YouTubeLounge.parseNowPlaying(body)
    assertEquals(42.5, state!!.first, 0.0)
    assertEquals(0.0, state.second, 0.0)
    val quoted = YouTubeLounge.parseNowPlaying("""[[2,["nowPlaying",{"currentTime":"42.5","duration":"120"}]]]""")
    assertEquals(42.5, quoted!!.first, 0.0)
    assertEquals(120.0, quoted.second, 0.0)
    assertNull(YouTubeLounge.parseNowPlaying("""[[0,["c","SID"]]]"""))
  }
}
