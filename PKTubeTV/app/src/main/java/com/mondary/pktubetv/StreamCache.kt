package com.mondary.pktubetv

import android.content.Context
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import java.io.File

/**
 * One LRU disk cache shared by every TV stream player: what was downloaded
 * stays readable after the player closes, rewinds and replays come straight
 * from disk, and the oldest data is evicted once the configured size is full.
 * Size 0 turns the cache off. The size change only takes effect when no
 * player is using the old cache.
 */
internal object StreamCache {
  private const val DIR = "pk_tv_stream_cache"
  private var cache: SimpleCache? = null
  private var sizeMb = 0

  @Synchronized
  fun get(context: Context, wantedMb: Int): SimpleCache? {
    if (wantedMb <= 0) {
      release()
      return null
    }
    if (cache != null && sizeMb == wantedMb) return cache
    release()
    sizeMb = wantedMb
    cache = SimpleCache(
      File(context.cacheDir, DIR),
      LeastRecentlyUsedCacheEvictor(wantedMb * 1024L * 1024L),
      StandaloneDatabaseProvider(context),
    )
    return cache
  }

  @Synchronized
  fun release() {
    cache?.release()
    cache = null
    sizeMb = 0
  }
}
