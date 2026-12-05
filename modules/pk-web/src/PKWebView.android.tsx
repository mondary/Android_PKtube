import { requireNativeView } from 'expo'
import * as React from 'react'

import { PKWebViewProps } from './PKWeb.types'

const NativeView: React.ComponentType<PKWebViewProps> = requireNativeView('PKWebView')

export default function PKWebView(props: PKWebViewProps) {
  return <NativeView {...props} />
}
