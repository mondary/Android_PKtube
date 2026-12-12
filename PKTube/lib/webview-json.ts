// Both bridges await a promise: Electron's resolves whatever the expression returns, and the
// Android module has executeJavaScriptAsync for it (a plain executeJavaScript there answers with
// the JSON of the promise itself). Android hands back the JSON text of the result, desktop the
// value itself.
export const evalWebviewJson = async <T = any>(webview: any, script: string): Promise<T | null> => {
  const evaluate = webview?.executeJavaScriptAsync ?? webview?.executeJavaScript
  if (typeof evaluate !== 'function') return null
  const raw = await evaluate.call(webview, script)
  if (raw == null || raw === '' || raw === 'null') return null
  return typeof raw === 'string' ? JSON.parse(raw) : raw
}
