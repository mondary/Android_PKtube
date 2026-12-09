import { requireNativeView } from 'expo'
import * as React from 'react'

import { PKWebViewProps } from './PKWeb.types'

// The module is PKWeb and the view it registers is PKWebView.
const NativeView: React.ComponentType<PKWebViewProps> = requireNativeView('PKWeb', 'PKWebView')

export default function PKWebView(props: PKWebViewProps) {
  return <NativeView {...props} />
}
