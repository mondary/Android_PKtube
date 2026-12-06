browser.runtime.onMessage.addListener((message) => {
  if (!message || message.type !== 'pktube-video' || typeof message.url !== 'string') return
  return browser.runtime.sendNativeMessage('pktube-video-detector', JSON.stringify(message))
})
