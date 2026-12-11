package expo.modules.noutubeview

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.graphics.BitmapFactory
import android.media.AudioManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Binder
import android.os.Build
import android.os.Bundle
import android.os.IBinder
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.util.Log
import android.support.v4.media.MediaBrowserCompat
import android.support.v4.media.MediaDescriptionCompat
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.media.session.MediaButtonReceiver
import androidx.media.MediaBrowserServiceCompat
import androidx.media.utils.MediaConstants
import java.net.URL
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.json.JSONArray
import org.json.JSONObject

// The speed button is a custom action, so it cannot ride on a media button
// intent the way play/pause and skip do; it gets its own service intent.
const val ACTION_CYCLE_PLAYBACK_RATE = "expo.modules.noutubeview.CYCLE_PLAYBACK_RATE"
// The car's like button is a custom action, so it rides its own service intent
// like the speed cycle does.
const val ACTION_TOGGLE_LIKE = "expo.modules.noutubeview.TOGGLE_LIKE"
private const val CAR_TAG = "NouService"
private const val ROOT_ID = "root"
private const val WATCH_LATER_ID = "watch-later"
private const val PLAYLISTS_ID = "playlists"
private const val YOUTUBE_HISTORY_ID = "youtube-history"
private const val PKTUBE_LIBRARY_ID = "pktube"
private const val VIDEO_PREFIX = "video:"
private const val PLAYLIST_PREFIX = "playlist:"
private const val REFRESH_PREFIX = "refresh:"
private const val REFRESH_ACTION = "refresh-catalog"
private val GOOGLE_MEDIA_CLIENTS = setOf(
  "com.google.android.projection.gearhead",
  "com.google.android.googlequicksearchbox",
  "com.google.android.gms",
)

// A single button can only walk one way through the rates, so keep the list
// short: the full set lives behind the toolbar's speed control.
private val PLAYBACK_RATE_CYCLE = listOf(1.0, 1.25, 1.5, 1.75, 2.0)

private data class NouCarPlayable(
  val item: NouCarItem,
  val queueId: String? = null,
  val queue: List<NouCarItem>? = null,
  val index: Int = -1,
)

// The button shows the rate it is set to rather than a fixed icon, and a custom
// action's icon has to be a resource, so every rate the toolbar offers has one
// drawn for it. Anything in between (a rate the page picked on its own) falls
// back to the plain gauge.
private val PLAYBACK_RATE_ICONS = mapOf(
  0.25 to R.drawable.speed_025x,
  0.5 to R.drawable.speed_05x,
  0.75 to R.drawable.speed_075x,
  1.0 to R.drawable.speed_1x,
  1.25 to R.drawable.speed_125x,
  1.5 to R.drawable.speed_15x,
  1.75 to R.drawable.speed_175x,
  2.0 to R.drawable.speed_2x,
  2.5 to R.drawable.speed_25x,
  3.0 to R.drawable.speed_3x,
  3.5 to R.drawable.speed_35x,
  4.0 to R.drawable.speed_4x
)

private fun speedIcon(rate: Double): Int {
  val match = PLAYBACK_RATE_ICONS.keys.minByOrNull { kotlin.math.abs(it - rate) }
  if (match == null || kotlin.math.abs(match - rate) > 0.01) {
    return R.drawable.speed
  }
  return PLAYBACK_RATE_ICONS.getValue(match)
}

private class NoisyAudioReceiver(private val pause: () -> Unit) : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY ||
      intent.action == BluetoothDevice.ACTION_ACL_DISCONNECTED
    ) {
      pause()
    }
  }
}

class NouService : MediaBrowserServiceCompat() {
  private lateinit var webView: NouWebView
  private val binder = NouBinder()
  private var mediaSession: MediaSessionCompat? = null
  private var notificationManager: NotificationManager? = null
  private var stateBuilder: PlaybackStateCompat.Builder? = null
  private val scope: CoroutineScope = CoroutineScope(Dispatchers.IO)
  private val carScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
  private val catalog by lazy { NouCarCatalog(this) }
  private val carItems = android.util.LruCache<String, NouCarPlayable>(400)
  private var carSearch: Job? = null
  private var customBrowseActionsSupported = false
  private var networkCallback: ConnectivityManager.NetworkCallback? = null
  @Volatile private var carPlayback: NouCarPlayback? = null
  private var carItem: NouCarItem? = null
  private var carQueue: List<NouCarItem>? = null
  private var carQueueId: String? = null
  private var carQueueIndex = -1
  private var carDuration = 0L
  // What the like button draws, kept from the page that plays.
  private var liked = false
  private val mainHandler = Handler(Looper.getMainLooper())
  private var sleepTimerDeadlineMs: Long? = null
  private var sleepTimerRunnable: Runnable? = null
  private var lastForegroundAttemptMs = 0L
  private var hasAttemptedForeground = false
  private val noisyReceiver = NoisyAudioReceiver { pausePlayback() }
  private var notificationDismissed = false
  private val NOTIFICATION_ID = 777
  private val CHANNEL_ID = "noutube"
  private val FOREGROUND_REASSERT_INTERVAL_MS = 60_000L

  inner class NouBinder : Binder() {
    fun getService(): NouService = this@NouService
  }

  override fun onCreate() {
    super.onCreate()
    // A broken snapshot or a missing Bluetooth permission must not take the
    // whole media browser down: the car would only show "app unavailable".
    runCatching { NouMediaLibrary.init(this) }
      .onFailure { Log.w(CAR_TAG, "media library unavailable", it) }
    mediaSession = MediaSessionCompat(this, "NouService").also { sessionToken = it.sessionToken }
    initCallback()
    setSessionState(PlaybackStateCompat.STATE_STOPPED, 0)
    val noisyEvents = IntentFilter().apply {
      addAction(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
      addAction(BluetoothDevice.ACTION_ACL_DISCONNECTED)
    }
    runCatching {
      ContextCompat.registerReceiver(this, noisyReceiver, noisyEvents, ContextCompat.RECEIVER_EXPORTED)
    }.onFailure { Log.w(CAR_TAG, "audio-becoming-noisy receiver unavailable", it) }
    NouMediaLibrary.listener = {
      mainHandler.post {
        notifyChildrenChanged("history")
        notifyChildrenChanged("library")
      }
    }
    // Coming out of a tunnel: invalidate the account lists so the car asks
    // again instead of keeping the empty folders it loaded while offline.
    runCatching {
      val manager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
      val callback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) {
          mainHandler.post {
            notifyChildrenChanged(ROOT_ID)
            notifyChildrenChanged(WATCH_LATER_ID)
            notifyChildrenChanged(PLAYLISTS_ID)
            notifyChildrenChanged(YOUTUBE_HISTORY_ID)
          }
        }
      }
      manager.registerDefaultNetworkCallback(callback)
      networkCallback = callback
    }.onFailure { Log.w(CAR_TAG, "network callback unavailable", it) }
  }

  // Android Auto binds with the media-browser action; the app's own WebView
  // binding carries no action and expects the local binder.
  override fun onBind(intent: Intent): IBinder? {
    if (intent.action == MediaBrowserServiceCompat.SERVICE_INTERFACE) {
      return super.onBind(intent)
    }
    return binder
  }

  private fun isAllowedClient(name: String, uid: Int): Boolean {
    if (uid == Process.myUid() || uid == Process.SYSTEM_UID) return true
    if (name !in (packageManager.getPackagesForUid(uid) ?: emptyArray())) return false
    if (packageManager.checkSignatures("android", name) == PackageManager.SIGNATURE_MATCH) return true
    if (packageManager.checkPermission(android.Manifest.permission.MEDIA_CONTENT_CONTROL, name) ==
        PackageManager.PERMISSION_GRANTED) return true
    // The exact package names are unique, and an update can re-sign a Google
    // app: a mismatched certificate used to make Android Auto unavailable.
    return name in GOOGLE_MEDIA_CLIENTS
  }

  override fun onGetRoot(clientPackageName: String, clientUid: Int, rootHints: Bundle?): BrowserRoot? {
    if (!isAllowedClient(clientPackageName, clientUid)) {
      Log.w(CAR_TAG, "media browser client denied: $clientPackageName (uid $clientUid)")
      return null
    }
    val actionLimit = rootHints?.getInt(
      MediaConstants.BROWSER_ROOT_HINTS_KEY_CUSTOM_BROWSER_ACTION_LIMIT,
      0,
    ) ?: 0
    customBrowseActionsSupported = actionLimit > 0
    return BrowserRoot(ROOT_ID, Bundle().apply {
      putBoolean(MediaConstants.BROWSER_SERVICE_EXTRAS_KEY_SEARCH_SUPPORTED, true)
      if (customBrowseActionsSupported) {
        putParcelableArrayList(
          MediaConstants.BROWSER_SERVICE_EXTRAS_KEY_CUSTOM_BROWSER_ACTION_ROOT_LIST,
          arrayListOf(refreshAction()),
        )
      }
    })
  }

  private fun refreshAction(): Bundle = Bundle().apply {
    putString(MediaConstants.EXTRAS_KEY_CUSTOM_BROWSER_ACTION_ID, REFRESH_ACTION)
    putString(MediaConstants.EXTRAS_KEY_CUSTOM_BROWSER_ACTION_LABEL, getString(R.string.car_refresh))
    putString(
      MediaConstants.EXTRAS_KEY_CUSTOM_BROWSER_ACTION_ICON_URI,
      Uri.parse("android.resource://$packageName/drawable/car_refresh").toString(),
    )
  }

  override fun onLoadChildren(parentId: String, result: Result<MutableList<MediaBrowserCompat.MediaItem>>) {
    when {
      parentId == ROOT_ID -> result.sendResult(mutableListOf(
        folder(WATCH_LATER_ID, getString(R.string.car_watch_later), getString(R.string.car_account_hint), actions = true),
        folder(PLAYLISTS_ID, getString(R.string.car_playlists), getString(R.string.car_account_hint), actions = true),
        folder(YOUTUBE_HISTORY_ID, getString(R.string.car_youtube_history), getString(R.string.car_account_hint), actions = true),
        folder(PKTUBE_LIBRARY_ID, "PKTube"),
      ))
      parentId == PKTUBE_LIBRARY_ID -> result.sendResult(mutableListOf(
        folder("history", getString(R.string.car_history)),
        folder("library", getString(R.string.car_library)),
      ))
      parentId == "history" || parentId == "library" -> result.sendResult(localItems(parentId))
      parentId == WATCH_LATER_ID ||
        parentId == PLAYLISTS_ID ||
        parentId == YOUTUBE_HISTORY_ID ||
        parentId.startsWith(PLAYLIST_PREFIX) -> loadDynamic(result, parentId)
      parentId.startsWith(REFRESH_PREFIX) -> {
        val target = parentId.removePrefix(REFRESH_PREFIX)
        loadItems(result) { dynamicItems(target) }
      }
      else -> result.sendResult(mutableListOf())
    }
  }

  private suspend fun dynamicItems(parentId: String): List<MediaBrowserCompat.MediaItem>? = when {
    parentId == WATCH_LATER_ID -> catalog.playlist("WL")?.let { playlistItems("WL", it) }
    parentId == PLAYLISTS_ID -> catalog.playlists()?.map {
      folder(PLAYLIST_PREFIX + it.id, it.title, artwork = it.artwork, actions = true)
    }
    parentId == YOUTUBE_HISTORY_ID -> catalog.history()?.map(::playable)
    parentId.startsWith(PLAYLIST_PREFIX) -> {
      val playlistId = parentId.removePrefix(PLAYLIST_PREFIX)
      catalog.playlist(playlistId)?.let { playlistItems(playlistId, it) }
    }
    else -> null
  }

  override fun onCustomAction(action: String, extras: Bundle, result: Result<Bundle>) {
    if (action != REFRESH_ACTION) {
      result.sendResult(Bundle())
      return
    }
    val mediaId = extras.getString(MediaConstants.EXTRAS_KEY_CUSTOM_BROWSER_ACTION_MEDIA_ITEM_ID)
    val target = if (mediaId == null || mediaId == ROOT_ID) {
      ROOT_ID
    } else {
      when {
        mediaId == WATCH_LATER_ID ||
          mediaId == PLAYLISTS_ID ||
          mediaId == YOUTUBE_HISTORY_ID ||
          mediaId.startsWith(PLAYLIST_PREFIX) -> mediaId
        else -> ROOT_ID
      }
    }
    // The browser may not call onLoadChildren off notifyChildrenChanged alone
    // (the same limitation the car has always had), so ask it to reopen the
    // node as part of the action result.
    notifyChildrenChanged(target)
    result.sendResult(Bundle().apply {
      putString(MediaConstants.EXTRAS_KEY_CUSTOM_BROWSER_ACTION_RESULT_BROWSE_NODE, target)
      putString(MediaConstants.EXTRAS_KEY_CUSTOM_BROWSER_ACTION_RESULT_REFRESH_ITEM, target)
      putString(MediaConstants.EXTRAS_KEY_CUSTOM_BROWSER_ACTION_RESULT_MESSAGE, getString(R.string.car_refreshed))
    })
  }

  override fun onSearch(query: String, extras: Bundle?, result: Result<MutableList<MediaBrowserCompat.MediaItem>>) {
    loadItems(result) { catalog.search(query)?.map(::playable) }
  }

  override fun onLoadItem(itemId: String, result: Result<MediaBrowserCompat.MediaItem>) {
    result.sendResult(carItems.get(itemId)?.let(::playable))
  }

  private fun loadDynamic(
    result: Result<MutableList<MediaBrowserCompat.MediaItem>>,
    target: String?,
  ) {
    loadItems(result, target) {
      target?.let { dynamicItems(it) }
    }
  }

  private fun loadItems(
    result: Result<MutableList<MediaBrowserCompat.MediaItem>>,
    refreshTarget: String? = null,
    load: suspend () -> List<MediaBrowserCompat.MediaItem>?,
  ) {
    result.detach()
    carScope.launch {
      val items = try {
        load()
      } catch (cancelled: kotlinx.coroutines.CancellationException) {
        throw cancelled
      } catch (error: Exception) {
        nouController.log("Android Auto catalog unavailable: ${error.javaClass.simpleName}")
        null
      }
      val children = mutableListOf<MediaBrowserCompat.MediaItem>()
      items?.let(children::addAll)
      // An explicit row is the guaranteed way out of a list the car cached
      // while offline; the custom browse action above is only available on
      // head units that support it.
      if (refreshTarget != null) {
        children += folder(
          REFRESH_PREFIX + refreshTarget,
          getString(R.string.car_refresh),
          getString(R.string.car_refresh_hint),
        )
      }
      result.sendResult(children)
    }
  }

  private fun folder(
    id: String,
    title: String,
    subtitle: String = "",
    artwork: String = "",
    actions: Boolean = false,
  ): MediaBrowserCompat.MediaItem {
    val description = MediaDescriptionCompat.Builder()
      .setMediaId(id)
      .setTitle(title)
      .setSubtitle(subtitle)
      .setIconUri(carArtworkUri(artwork))
    if (actions && customBrowseActionsSupported) {
      description.setExtras(Bundle().apply {
        putStringArrayList(
          MediaConstants.DESCRIPTION_EXTRAS_KEY_CUSTOM_BROWSER_ACTION_ID_LIST,
          arrayListOf(REFRESH_ACTION),
        )
      })
    }
    return MediaBrowserCompat.MediaItem(description.build(), MediaBrowserCompat.MediaItem.FLAG_BROWSABLE)
  }

  private fun playlistItems(playlistId: String, items: List<NouCarItem>): List<MediaBrowserCompat.MediaItem> =
    items.mapIndexed { index, item ->
      playable(NouCarPlayable(item, playlistId, items, index))
    }

  private fun playable(item: NouCarItem): MediaBrowserCompat.MediaItem = playable(NouCarPlayable(item))

  private fun playable(playable: NouCarPlayable): MediaBrowserCompat.MediaItem {
    val item = playable.item
    // Include playlist identity in the media id so the same video can be
    // selected from different lists without losing the queue it belongs to.
    val id = buildString {
      append(VIDEO_PREFIX)
      append(item.id)
      if (playable.queue != null && playable.queueId != null) {
        append(':')
        append(playable.queueId)
        append(':')
        append(playable.index)
      }
    }
    carItems.put(id, playable)
    return MediaBrowserCompat.MediaItem(MediaDescriptionCompat.Builder()
      .setMediaId(id)
      .setTitle(item.title)
      .setSubtitle(item.subtitle)
      .setIconUri(carArtworkUri(item.artwork, item.id))
      .build(), MediaBrowserCompat.MediaItem.FLAG_PLAYABLE)
  }

  private fun localItems(source: String): MutableList<MediaBrowserCompat.MediaItem> {
    val items = mutableListOf<MediaBrowserCompat.MediaItem>()
    val array = runCatching { JSONArray(NouMediaLibrary.json) }.getOrNull() ?: return items
    for (index in 0 until array.length()) {
      val entry = array.optJSONObject(index) ?: continue
      if (entry.optString("source") != source) continue
      val uri = Uri.parse(entry.optString("url"))
      if (uri.scheme != "https" || uri.host !in setOf("youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be")) continue
      val title = entry.optString("title").ifBlank { "YouTube" }
      val id = youtubeVideoId(uri)
      val list = uri.getQueryParameter("list")
      if (id != null) {
        items += playable(NouCarItem(id, title, entry.optString("subtitle")))
      } else if (list != null && CAR_PLAYLIST_ID.matches(list)) {
        items += folder(PLAYLIST_PREFIX + list, title)
      }
    }
    return items
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    // Only media buttons arrive through startForegroundService; the plain
    // startService from NouTubeView.initService must fall through untouched or
    // it would stop the service it just started.
    if (intent?.action == Intent.ACTION_MEDIA_BUTTON) {
      // startForegroundService arms a 5s startForeground deadline on O+, and
      // the service may well be demoted at that point (that is the bug this
      // whole file works around), so promote it here instead of waiting for
      // the next progress tick, whose throttle could swallow the promotion.
      if (mediaSession == null) {
        // Already exited: nothing left to play, just satisfy the deadline.
        settleForegroundDeadline()
        stopSelf()
        return START_NOT_STICKY
      }
      // A dismissed notification has nothing to promote, but the deadline was
      // armed all the same, so it still has to be answered. Playing again
      // clears the dismissal and re-promotes on the next progress tick.
      if (notificationDismissed) {
        settleForegroundDeadline()
      } else {
        ensureForeground(force = true)
      }
      MediaButtonReceiver.handleIntent(mediaSession, intent)
    }
    if (intent?.action == ACTION_CYCLE_PLAYBACK_RATE && mediaSession != null) {
      cyclePlaybackRate()
    }
    if (intent?.action == ACTION_TOGGLE_LIKE && mediaSession != null) {
      toggleLike()
    }
    // The car or the phone binds again when it needs this service.
    return START_NOT_STICKY
  }

  // The phone can rebind without changing the car's media session token.
  fun initialize(view: NouWebView) {
    webView = view
  }

  fun setSleepTimerDeadline(deadlineMs: Long) {
    val remainingMs = maxOf(0L, deadlineMs - SystemClock.elapsedRealtime())
    sleepTimerDeadlineMs = SystemClock.elapsedRealtime() + remainingMs
    sleepTimerRunnable?.let(mainHandler::removeCallbacks)
    val runnable = Runnable {
      sleepTimerRunnable = null
      sleepTimerDeadlineMs = null
      pausePlayback()
      nouController.emitSleepTimerExpired()
    }
    sleepTimerRunnable = runnable
    mainHandler.postDelayed(runnable, remainingMs)
    nouController.emitSleepTimerSet(getSleepTimerRemainingMs())
  }

  fun clearSleepTimer(emitEvent: Boolean = true) {
    sleepTimerRunnable?.let(mainHandler::removeCallbacks)
    sleepTimerRunnable = null
    sleepTimerDeadlineMs = null
    if (emitEvent) {
      nouController.emitSleepTimerCleared()
    }
  }

  fun getSleepTimerRemainingMs(): Long? {
    val deadlineMs = sleepTimerDeadlineMs ?: return null
    return maxOf(0L, deadlineMs - SystemClock.elapsedRealtime())
  }

  private fun phoneCommand(script: String) {
    if (!::webView.isInitialized) return
    try {
      webView.evaluateJavascript(script, null)
    } catch (error: Exception) {
      // The page can already be gone while the service is still winding down.
    }
  }

  private fun pausePlayback() {
    carSearch?.cancel()
    val player = carPlayback
    if (player != null) player.pause() else phoneCommand("NouTube.pause()")
  }

  private fun closeCarPlayback() {
    carSearch?.cancel()
    carPlayback?.close()
    carPlayback = null
    carItem = null
    carQueue = null
    carQueueId = null
    carQueueIndex = -1
    carDuration = 0
    stateBuilder = null
  }

  private fun skipCarQueue(direction: Int): Boolean {
    val queue = carQueue ?: return false
    val nextIndex = carQueueIndex + direction
    if (nextIndex !in queue.indices) return true
    playCar(NouCarPlayable(queue[nextIndex], carQueueId, queue, nextIndex))
    return true
  }

  fun advanceCarQueue(expectedVideoId: String): Boolean {
    if (carItem?.id != expectedVideoId) return false
    return skipCarQueue(1)
  }

  private fun canSkipPrevious(): Boolean =
    carQueue?.let { carQueueIndex > 0 } ?: (carItem == null)

  private fun canSkipNext(): Boolean =
    carQueue?.let { carQueueIndex in 0 until it.lastIndex } ?: (carItem == null)

  private fun seekPlayback(offset: Long) {
    val player = carPlayback
    if (player != null) player.seekBy(offset) else phoneCommand("NouTube.seekBy($offset)")
  }

  private fun publishCarMetadata(item: NouCarItem, seconds: Long) {
    val artwork = carArtworkUri(item.artwork, item.id).toString()
    mediaSession?.setMetadata(MediaMetadataCompat.Builder()
      .putString(MediaMetadataCompat.METADATA_KEY_MEDIA_ID, VIDEO_PREFIX + item.id)
      .putString(MediaMetadataCompat.METADATA_KEY_TITLE, item.title)
      .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, item.subtitle)
      .putString(MediaMetadataCompat.METADATA_KEY_ALBUM_ART_URI, artwork)
      .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, seconds * 1000)
      .build())
  }

  private fun carError(message: Int) {
    setSessionState(PlaybackStateCompat.STATE_ERROR, 0, getString(message))
    postNotification()
  }

  private fun playCar(playable: NouCarPlayable) {
    val item = playable.item
    phoneCommand("NouTube.pause()")
    carSearch?.cancel()
    carItem = item
    carQueue = playable.queue
    carQueueId = playable.queueId
    carQueueIndex = playable.index
    carDuration = 0
    stateBuilder = null
    notificationDismissed = false
    mediaSession?.isActive = true
    publishCarMetadata(item, 0)
    setSessionState(PlaybackStateCompat.STATE_BUFFERING, 0)
    val phone = if (::webView.isInitialized) webView else null
    if (phone == null) {
      playCarOnHiddenView(item)
      return
    }
    // The phone's own page is attached to a window, so its sound is routed like
    // any other YouTube playback, the car included. The hidden player stays as
    // the fallback for when that page cannot take the video (app gone, a page
    // that is not YouTube).
    val playlist = playable.queueId?.let { "&list=${Uri.encode(it)}" }.orEmpty()
    val url = "$CAR_YOUTUBE/watch?v=${item.id}$playlist"
    try {
      phone.evaluateJavascript(
        "window.NouTube?.navigateWatch?.(${JSONObject.quote(url)}) ? 'ok' : 'no'",
      ) { result ->
        if (result?.contains("ok") == true) {
          carPlayback?.close()
          carPlayback = null
          ensureForeground(force = true)
        } else {
          playCarOnHiddenView(item)
        }
      }
    } catch (error: Exception) {
      playCarOnHiddenView(item)
    }
  }

  private fun playCarOnHiddenView(item: NouCarItem) {
    val player = try {
      carPlayback ?: NouCarPlayback(this,
        progress = { playing, position, duration, likedNow ->
          if (likedNow != liked) setLiked(likedNow)
          if (duration != carDuration) {
            carDuration = duration
            carItem?.let { publishCarMetadata(it, duration) }
          }
          notifyMediaProgress(playing, position)
        },
        ended = { skipCarQueue(1) },
        failed = {
          closeCarPlayback()
          carError(R.string.car_playback_failed)
          stopForeground(STOP_FOREGROUND_REMOVE)
        })
    } catch (error: Exception) {
      nouController.log("Android Auto playback unavailable: ${error.javaClass.simpleName}")
      carError(R.string.car_playback_failed)
      return
    }
    carPlayback = player
    player.load(item.id)
    ensureForeground(force = true)
  }

  private fun initCallback() {
    val callback = object : MediaSessionCompat.Callback() {
      override fun onPlay() {
        val player = carPlayback
        if (player != null) player.play() else phoneCommand("NouTube.play()")
      }

      override fun onPlayFromMediaId(mediaId: String?, extras: Bundle?) {
        if (mediaId == null || !mediaId.startsWith(VIDEO_PREFIX)) return
        val value = mediaId.removePrefix(VIDEO_PREFIX)
        val playable = carItems.get(mediaId)
        val id = playable?.item?.id
          ?: value.substringBefore(':').takeIf(CAR_VIDEO_ID::matches)
          ?: youtubeVideoId(Uri.parse(value))
          ?: return
        carSearch?.cancel()
        playCar(playable ?: NouCarPlayable(NouCarItem(id, "YouTube")))
      }

      override fun onPlayFromSearch(query: String?, extras: Bundle?) {
        if (query.isNullOrBlank()) {
          onPlay()
          return
        }
        carSearch?.cancel()
        carSearch = carScope.launch {
          val matches = try {
            catalog.search(query)
          } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
          } catch (_: Exception) {
            null
          }
          val first = matches?.firstOrNull()
          if (first != null) playCar(NouCarPlayable(first))
          else carError(if (matches == null) R.string.car_browse_failed else R.string.car_no_results)
        }
      }

      override fun onPause() {
        pausePlayback()
      }

      override fun onSkipToPrevious() {
        if (!skipCarQueue(-1) && carPlayback == null) phoneCommand("NouTube.prev()")
      }

      override fun onSkipToNext() {
        if (!skipCarQueue(1) && carPlayback == null) phoneCommand("NouTube.next()")
      }

      override fun onRewind() {
        seekPlayback(-10)
      }

      override fun onFastForward() {
        seekPlayback(30)
      }

      override fun onSeekTo(pos: Long) {
        val player = carPlayback
        if (player != null) player.seekTo(maxOf(0L, pos) / 1000)
        else phoneCommand("NouTube.seekTo(${maxOf(0L, pos) / 1000.0})")
      }

      override fun onCustomAction(action: String?, extras: Bundle?) {
        when (action) {
          "Speed" -> cyclePlaybackRate()
          "Like" -> toggleLike()
          "Close" -> {
            onStop()
          }
        }
      }

      override fun onStop() {
        pausePlayback()
        closeCarPlayback()
        setSessionState(PlaybackStateCompat.STATE_STOPPED, 0)
        dismissNotification()
      }
    }
    mediaSession?.setCallback(callback)
    mediaSession?.setActive(true)
  }

  // The rate JS reports back arrives through setSettings, but a second tap can
  // land before that round-trip finishes, so step the cached value here too.
  private fun cyclePlaybackRate() {
    val current = NouMediaButtons.playbackRate
    val next = PLAYBACK_RATE_CYCLE.firstOrNull { it > current + 0.01 } ?: PLAYBACK_RATE_CYCLE.first()
    NouMediaButtons.playbackRate = next
    val player = carPlayback
    if (player != null) player.setRate(next) else phoneCommand("NouTube.setPlaybackRate($next)")
    refreshNotification()
  }

  /* Liked state reported by the page (phone) or the hidden player. The session
   * rebuild is what redraws the like button, filled or outlined. */
  fun setLiked(value: Boolean) {
    if (liked == value) return
    liked = value
    refreshNotification()
  }

  private fun toggleLike() {
    val player = carPlayback
    if (player != null) {
      player.toggleLike { likedNow -> setLiked(likedNow) }
    } else {
      phoneCommand("NouTube.toggleLike()")
    }
  }

  fun getContentIntent(): PendingIntent {
    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
      ?: Intent(Intent.ACTION_MAIN).setPackage(packageName)
    launchIntent.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(
      this,
      0,
      launchIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
  }

  fun buildNotification(): Notification {
    val session = mediaSession!!
    // Metadata is null when the service got restarted and no video change has
    // happened yet; the notification must still build so ensureForeground works.
    val metadata = session.getController().getMetadata()
    val title = metadata?.getString(MediaMetadataCompat.METADATA_KEY_TITLE) ?: "PKTube"
    val author = metadata?.getString(MediaMetadataCompat.METADATA_KEY_ARTIST) ?: ""
    val largeIcon = metadata?.getBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART)
    val playActionIntent =
      MediaButtonReceiver.buildMediaButtonPendingIntent(
        this,
        PlaybackStateCompat.ACTION_PLAY_PAUSE
      )
    val prevActionIntent =
      MediaButtonReceiver.buildMediaButtonPendingIntent(
        this,
        PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
      )
    val nextActionIntent =
      MediaButtonReceiver.buildMediaButtonPendingIntent(
        this,
        PlaybackStateCompat.ACTION_SKIP_TO_NEXT
      )
    val stopActionIntent =
      MediaButtonReceiver.buildMediaButtonPendingIntent(
        this,
        PlaybackStateCompat.ACTION_STOP
      )
    val rewindActionIntent =
      MediaButtonReceiver.buildMediaButtonPendingIntent(
        this,
        PlaybackStateCompat.ACTION_REWIND
      )
    val forwardActionIntent =
      MediaButtonReceiver.buildMediaButtonPendingIntent(
        this,
        PlaybackStateCompat.ACTION_FAST_FORWARD
      )
    val speedActionIntent = PendingIntent.getService(
      this,
      1,
      Intent(this, NouService::class.java).setAction(ACTION_CYCLE_PLAYBACK_RATE),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )
    val likeActionIntent = PendingIntent.getService(
      this,
      2,
      Intent(this, NouService::class.java).setAction(ACTION_TOGGLE_LIKE),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val statePlaying = mediaSession?.getController()?.getPlaybackState()?.state == PlaybackStateCompat.STATE_PLAYING
    val builder = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.icon)
      .setLargeIcon(largeIcon)
      .setContentTitle(title)
      .setContentText(author)
      .setContentIntent(getContentIntent())
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)

    // The compact view takes action indices, not actions, so collecting them
    // while the buttons go in is what keeps play/pause centred no matter which
    // of the optional buttons are on.
    val compactActions = mutableListOf<Int>()
    var actionIndex = 0
    if (NouMediaButtons.showPrev && canSkipPrevious()) {
      builder.addAction(android.R.drawable.ic_media_previous, "Previous", prevActionIntent)
      compactActions.add(actionIndex++)
    }
    builder.addAction(
      if (statePlaying) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play,
      "Pause",
      playActionIntent
    )
    compactActions.add(actionIndex++)
    if (NouMediaButtons.showNext && canSkipNext()) {
      builder.addAction(android.R.drawable.ic_media_next, "Next", nextActionIntent)
      compactActions.add(actionIndex)
    }
    // Below Android 13 the shade renders these actions and ignores the
    // session's custom ones, so every optional button needs an entry here too.
    // None of them goes in the compact view, so they need no index; the order
    // is the settings order, which is the order they get dropped in when there
    // are more buttons on than the shade will draw.
    if (NouMediaButtons.showLike) {
      builder.addAction(if (liked) R.drawable.liked else R.drawable.like, if (liked) "Liked" else "Like", likeActionIntent)
    }
    if (NouMediaButtons.showRewind) {
      builder.addAction(R.drawable.rewind, "Rewind", rewindActionIntent)
    }
    if (NouMediaButtons.showForward) {
      builder.addAction(R.drawable.forward, "Forward", forwardActionIntent)
    }
    if (NouMediaButtons.showSpeed) {
      builder.addAction(speedIcon(NouMediaButtons.playbackRate), "Speed", speedActionIntent)
    }
    if (NouMediaButtons.showClose) {
      builder.addAction(R.drawable.close, "Close", stopActionIntent)
    }
    builder.setStyle(
      androidx.media.app.NotificationCompat.MediaStyle()
        .setMediaSession(mediaSession!!.getSessionToken())
        .setShowActionsInCompactView(*compactActions.toIntArray())
    )
    return builder.build()
  }

  fun setPlaybackState(playing: Boolean, pos: Long = 0) {
    setSessionState(if (playing) PlaybackStateCompat.STATE_PLAYING else PlaybackStateCompat.STATE_PAUSED, pos)
  }

  private fun setSessionState(state: Int, pos: Long, error: String? = null) {
    if (stateBuilder == null) {
      val builder = PlaybackStateCompat.Builder()
      // Android 13+ builds the shade's controls from the session rather than
      // from the notification's own actions: Previous and Next take their own
      // slots, the custom actions below fill what is left, and on a Pixel that
      // is four buttons in total next to the seek bar. So the order here is the
      // settings order, and whatever does not fit falls off the end.
      if (NouMediaButtons.showLike) {
        builder.addCustomAction(
          PlaybackStateCompat.CustomAction.Builder(
            "Like",
            if (liked) "Liked" else "Like",
            if (liked) R.drawable.liked else R.drawable.like,
          ).build()
        )
      }
      if (NouMediaButtons.showSpeed) {
        builder.addCustomAction(
          PlaybackStateCompat.CustomAction.Builder(
            "Speed",
            "Speed",
            speedIcon(NouMediaButtons.playbackRate)
          ).build()
        )
      }
      // ACTION_STOP gets no slot of its own up there, so Close only shows as a
      // custom action. Below 13 the notification action is what renders, and
      // adding it here too would double it up.
      if (NouMediaButtons.showClose && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        builder.addCustomAction(
          PlaybackStateCompat.CustomAction.Builder("Close", "Close", R.drawable.close).build()
        )
      }
      var actions = PlaybackStateCompat.ACTION_PLAY_PAUSE or
        PlaybackStateCompat.ACTION_PLAY or
        PlaybackStateCompat.ACTION_PAUSE or
        PlaybackStateCompat.ACTION_STOP or
        PlaybackStateCompat.ACTION_SEEK_TO or
        PlaybackStateCompat.ACTION_PLAY_FROM_MEDIA_ID or
        PlaybackStateCompat.ACTION_PLAY_FROM_SEARCH
      if (NouMediaButtons.showPrev && canSkipPrevious()) {
        actions = actions or PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
      }
      if (NouMediaButtons.showNext && canSkipNext()) {
        actions = actions or PlaybackStateCompat.ACTION_SKIP_TO_NEXT
      }
      stateBuilder = builder.setActions(actions)
    }
    val playbackState = stateBuilder!!
      .setErrorMessage(if (error == null) 0 else PlaybackStateCompat.ERROR_CODE_APP_ERROR, error)
      .setState(state, pos * 1000, if (state == PlaybackStateCompat.STATE_PLAYING) 1.0f else 0.0f)
      .build()
    mediaSession?.setPlaybackState(playbackState)
  }

  private fun ensureNotificationManager() {
    if (notificationManager == null) {
      val channel = NotificationChannel(CHANNEL_ID, "PKTube", NotificationManager.IMPORTANCE_LOW)
      channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC)

      notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      notificationManager?.createNotificationChannel(channel)
    }
  }

  // The system can silently drop the service's foreground state while the app
  // is in the background (observed on Android 17: FOREGROUND_SERVICE_STOP
  // ~18min after backgrounding, with the process and binding alive). A cached
  // app playing audio is then fair game for the background-CPU killer, which
  // ends up shooting the WebView renderer mid-playback (#309, #146, #206).
  // The demotion happens without any callback, so while playback is running,
  // re-assert the foreground state at least once a minute.
  private fun ensureForeground(force: Boolean = false) {
    if (mediaSession == null || notificationDismissed) {
      return
    }
    val now = SystemClock.elapsedRealtime()
    // Throttle attempts, not successes: a service the system keeps refusing to
    // promote would otherwise rebuild a notification and log on every progress
    // tick. The flag is what gates the first attempt, because elapsedRealtime
    // is time since boot and would be under the interval right after one.
    if (!force &&
      hasAttemptedForeground &&
      now - lastForegroundAttemptMs < FOREGROUND_REASSERT_INTERVAL_MS
    ) {
      return
    }
    hasAttemptedForeground = true
    lastForegroundAttemptMs = now
    try {
      ensureNotificationManager()
      startForegroundNow(buildNotification())
    } catch (e: Exception) {
      // ForegroundServiceStartNotAllowedException and friends: keep playing,
      // retry on the next tick after the interval or when the app is
      // foregrounded again.
      nouController.log("startForeground failed: ${e.message}")
    }
  }

  // A settings change adds or drops buttons, so both the cached state builder
  // and the posted notification have to be rebuilt from the current state.
  fun refreshNotification() {
    if (mediaSession == null) {
      return
    }
    stateBuilder = null
    val playbackState = mediaSession?.getController()?.getPlaybackState()
    setSessionState(
      playbackState?.state ?: PlaybackStateCompat.STATE_STOPPED,
      (playbackState?.position ?: 0L) / 1000,
      playbackState?.errorMessage?.toString(),
    )
    postNotification()
  }

  private fun postNotification() {
    if (mediaSession == null || notificationDismissed) {
      return
    }
    notificationManager?.notify(NOTIFICATION_ID, buildNotification())
  }

  // The Close action only takes the player off the shade; the service and its
  // session stay around so playback resumed from the app can bring the
  // notification back. The pause it triggers arrives as a progress tick, which
  // would re-post the notification straight away, so posting stays blocked
  // until playback actually starts again.
  private fun dismissNotification() {
    notificationDismissed = true
    mediaSession?.setActive(false)
    stopForeground(STOP_FOREGROUND_REMOVE)
    notificationManager?.cancel(NOTIFICATION_ID)
    lastForegroundAttemptMs = 0L
    hasAttemptedForeground = false
  }

  private fun startForegroundNow(notification: Notification) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  // A startForegroundService that arrives after exit() still has to be
  // answered with a startForeground call, or the system kills the process.
  // There is no session to build a media notification from, so show nothing
  // and drop it again right away.
  private fun settleForegroundDeadline() {
    try {
      ensureNotificationManager()
      startForegroundNow(
        NotificationCompat.Builder(this, CHANNEL_ID)
          .setSmallIcon(R.drawable.icon)
          .setContentTitle("PKTube")
          .build()
      )
      stopForeground(STOP_FOREGROUND_REMOVE)
    } catch (e: Exception) {
      nouController.log("settleForegroundDeadline failed: ${e.message}")
    }
  }

  fun notify(title: String, author: String, seconds: Long, thumbnail: String) {
    if (carPlayback != null) return
    val metadataBuilder = MediaMetadataCompat.Builder()
      .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
      .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, author)
      .putLong(
        MediaMetadataCompat.METADATA_KEY_DURATION,
        seconds * 1000
      )
    if (thumbnail != "") {
      scope.launch {
        // A thumbnail that fails to load (404, offline) only costs the album
        // art; uncaught here it would take the whole app down.
        val largeIcon = try {
          URL(thumbnail).openStream().use { BitmapFactory.decodeStream(it) }
        } catch (e: Exception) {
          nouController.log("notify thumbnail failed: ${e.message}")
          return@launch
        }
        val metadata = metadataBuilder.putBitmap(
          MediaMetadataCompat.METADATA_KEY_ALBUM_ART,
          largeIcon
        )
          .build()
        if (carPlayback == null) mediaSession?.setMetadata(metadata)
      }
    }
    mediaSession?.setMetadata(metadataBuilder.build())
    ensureForeground()
    postNotification()
    // This runs on the bridge thread, and the url has to be read on the main
    // one. Progress takes the same route so the two arrive in order.
    mainHandler.post {
      val host = if (::webView.isInitialized) Uri.parse(webView.url ?: "").host else null
      NouDiscord.setMedia(title, author, seconds, thumbnail, host == "music.youtube.com")
    }
  }

  fun notifyProgress(playing: Boolean, pos: Long) {
    if (carPlayback != null) {
      if (playing) mainHandler.post {
        if (carPlayback != null) phoneCommand("NouTube.pause()")
      }
      return
    }
    notifyMediaProgress(playing, pos)
    mainHandler.post { NouDiscord.setProgress(playing, pos) }
  }

  private fun notifyMediaProgress(playing: Boolean, pos: Long) {
    val statePlaying = mediaSession?.getController()?.getPlaybackState()?.state == PlaybackStateCompat.STATE_PLAYING
    setPlaybackState(playing, pos)
    if (playing) {
      // Playing again after a Close: bring the session and the notification back.
      if (notificationDismissed) {
        notificationDismissed = false
        mediaSession?.setActive(true)
      }
      ensureForeground()
    }
    if (statePlaying != playing) {
      postNotification()
    }
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    // The service is started (not only bound), so swiping the app away no
    // longer stops it implicitly. Mirror the old behavior: no app, no player.
    if (carPlayback == null) {
      pausePlayback()
      exit()
    }
    super.onTaskRemoved(rootIntent)
  }

  fun exit() {
    closeCarPlayback()
    NouDiscord.clear()
    clearSleepTimer(false)
    notificationDismissed = false
    stopForeground(STOP_FOREGROUND_REMOVE)
    lastForegroundAttemptMs = 0L
    hasAttemptedForeground = false
    notificationManager?.cancel(NOTIFICATION_ID)
    notificationManager = null
    setSessionState(PlaybackStateCompat.STATE_STOPPED, 0)
    mediaSession?.setMetadata(null)
    stopSelf()
  }

  override fun onDestroy() {
    NouMediaLibrary.listener = null
    networkCallback?.let { callback ->
      runCatching {
        (getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager)
          .unregisterNetworkCallback(callback)
      }
    }
    networkCallback = null
    closeCarPlayback()
    carScope.cancel()
    scope.cancel()
    unregisterReceiver(noisyReceiver)
    clearSleepTimer(false)
    mediaSession?.release()
    mediaSession = null
    super.onDestroy()
  }
}
