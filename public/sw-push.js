// Web Push handler loaded via Workbox `importScripts` into the generated Service Worker (`sw.js`).
// Always shows a visible notification on every push event to satisfy iOS Safari's `userVisibleOnly: true` rule.

self.addEventListener('push', function (event) {
  var data = {}
  if (event.data) {
    try {
      var parsed = event.data.json()
      if (parsed && typeof parsed === 'object') data = parsed
    } catch {
      data = {}
    }
  }

  var title = typeof data.title === 'string' && data.title.trim() ? data.title.trim() : 'Rest done'
  var body =
    typeof data.body === 'string' && data.body.trim() ? data.body.trim() : 'Time for your next set.'
  var tag = typeof data.tag === 'string' && data.tag ? data.tag : 'clifts-rest'
  var url = typeof data.url === 'string' && data.url ? data.url : '/'

  event.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      tag: tag,
      renotify: true,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: url },
    }),
  )
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()

  var rawUrl =
    event.notification && event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/'
  var targetUrl = '/'
  try {
    var resolved = new URL(rawUrl, self.location.origin)
    if (resolved.origin === self.location.origin) targetUrl = resolved.href
  } catch {
    targetUrl = self.location.origin + '/'
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (var i = 0; i < clientList.length; i++) {
        var client = clientList[i]
        try {
          if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
            return client.focus()
          }
        } catch {
          // Ignore clients with non-parseable URLs
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(targetUrl)
    }),
  )
})
