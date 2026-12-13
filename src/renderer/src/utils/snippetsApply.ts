export function applySnippetsCss(css: string): void {
  const style = document.getElementById('custom-css')
  if (style) {
    style.textContent = css
    return
  }
  if (!css) return
  const el = document.createElement('style')
  el.id = 'custom-css'
  el.textContent = css
  document.head.appendChild(el)
}
