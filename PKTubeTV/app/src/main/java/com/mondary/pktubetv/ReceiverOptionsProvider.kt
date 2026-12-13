package com.mondary.pktubetv

import android.content.Context
import com.google.android.gms.cast.tv.CastReceiverOptions
import com.google.android.gms.cast.tv.ReceiverOptionsProvider

class ReceiverOptionsProvider : ReceiverOptionsProvider {
  override fun getOptions(context: Context): CastReceiverOptions =
    CastReceiverOptions.Builder(context).setStatusText("PKTube TV").build()
}
