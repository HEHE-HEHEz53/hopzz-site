$ErrorActionPreference = 'Stop'
$f = 'D:\DSH\work\music\static\player.js'
$c = [System.IO.File]::ReadAllText($f, [System.Text.Encoding]::UTF8)

function Cut($startMarker, $endMarker, $replacement, $label) {
  $i = $script:c.IndexOf($startMarker)
  $j = $script:c.IndexOf($endMarker, $i + $startMarker.Length)
  if ($i -lt 0 -or $j -lt 0) { "  [SKIP] $label"; return }
  $script:c = $script:c.Substring(0, $i) + $replacement + $script:c.Substring($j)
  "  [OK]   $label"
}

# 找到 loadAudioFromCache / setCacheBadge / prepareAudio 这一段，整体替换成「流式优先 + 后台缓存」
$startMarker = "  function loadAudioFromCache(signedUrl) {"
$endMarker = "  function attachAudio(url, cached) {"
$replacement = @'
  function cacheHitUrl() {
    // 命中缓存就返回 blob URL；没有缓存/不支持就返回空串（走流式）
    if (!('caches' in window)) return Promise.resolve('');
    return caches.open(AUDIO_CACHE).then(function (cache) {
      return cache.match(new Request(cacheKeyUrl()));
    }).then(function (hit) {
      if (!hit) return '';
      return hit.blob().then(function (blob) {
        if (state.objectUrl) {
          try { URL.revokeObjectURL(state.objectUrl); } catch (err) { /* ignore */ }
        }
        state.objectUrl = URL.createObjectURL(blob);
        return state.objectUrl;
      });
    }).catch(function () { return ''; });
  }

  function setCacheBadge(cached) {
    var badge = document.getElementById('cacheBadge');
    if (!badge) {
      badge = document.createElement('span');
      badge.id = 'cacheBadge';
      badge.className = 'cache-badge';
      var host = el.artist && el.artist.parentNode ? el.artist.parentNode : null;
      if (host) host.appendChild(badge);
    }
    if (!badge) return;
    badge.textContent = cached ? '已缓存' : '缓存中…';
    badge.title = cached ? '整段音频已存在浏览器里，下次秒开、不占网络' : '正在后台缓存，不影响播放';
    badge.hidden = false;
  }

  /** 后台把整段音频存进 Cache Storage；不影响正在进行的流式播放。 */
  function cacheInBackground(signedUrl) {
    if (!('caches' in window) || state.cacheStarted) return;
    state.cacheStarted = true;
    setTimeout(function () {
      fetch(signedUrl, { credentials: 'same-origin', cache: 'no-store' })
        .then(function (res) {
          if (!res.ok) throw new Error('HTTP ' + res.status);
          return caches.open(AUDIO_CACHE).then(function (cache) {
            return cache.put(new Request(cacheKeyUrl()), res.clone());
          });
        })
        .then(function () {
          pruneCache(rememberCached(TRACK_ID));
          setCacheBadge(true);
        })
        .catch(function () {
          setCacheBadge(false);
        });
    }, 6000);
  }

  function prepareAudio() {
    app.classList.add('is-loading');
    fetchAudioUrl()
      .then(function (url) {
        return cacheHitUrl().then(function (cachedSrc) {
          if (cachedSrc) {
            attachAudio(cachedSrc, true);
            return;
          }
          // 没缓存：立刻流式播放，播稳后再后台缓存
          attachAudio(url, false);
          setCacheBadge(false);
          cacheInBackground(url);
        });
      })
      .catch(function (err) {
        app.classList.remove('is-loading');
        showFatal(err && err.message ? err.message : '音频加载失败');
      });
  }

'@
Cut $startMarker $endMarker $replacement '替换为流式优先 + 后台缓存'

# state 增加 cacheStarted
$c = $c.Replace("    objectUrl: '',", "    objectUrl: '',`n    cacheStarted: false,")

# attachAudio：预加载策略 + 缓存标记只在不缓存时显示
$c = $c.Replace("    audio.playbackRate = state.rate;`n    app.classList.remove('is-loading');`n    setCacheBadge(!!cached);", "    audio.playbackRate = state.rate;`n    audio.preload = 'auto';`n    app.classList.remove('is-loading');`n    if (cached) setCacheBadge(true);`n    else { var badge = document.getElementById('cacheBadge'); if (badge) badge.hidden = true; }")

# refreshSource 也改回流式
$oldRefresh = @'
    fetchAudioUrl()
      .then(function (url) { return loadAudioFromCache(url); })
      .then(function (result) {
        state.audioUrl = result.src;
        audio.src = result.src;
        setCacheBadge(!!result.cached);
        audio.addEventListener('loadedmetadata', function once() {
          audio.removeEventListener('loadedmetadata', once);
          try { audio.currentTime = at; } catch (err) { /* ignore */ }
          if (wasPlaying) audio.play().catch(function () {});
        });
      })
'@
$newRefresh = @'
    fetchAudioUrl()
      .then(function (url) {
        state.audioUrl = url;
        audio.src = url;
        audio.addEventListener('loadedmetadata', function once() {
          audio.removeEventListener('loadedmetadata', once);
          try { audio.currentTime = at; } catch (err) { /* ignore */ }
          if (wasPlaying) audio.play().catch(function () {});
        });
      })
'@
if ($c.Contains($oldRefresh)) { $c = $c.Replace($oldRefresh, $newRefresh); "  [OK]   refreshSource 回流式" }
else { "  [SKIP] refreshSource" }

[System.IO.File]::WriteAllText($f, $c, (New-Object System.Text.UTF8Encoding $false))
& 'D:\IT\nodejs\node.exe' --check $f 2>&1 | Out-String
"node --check EXIT=$LASTEXITCODE"
Select-String -Path $f -Pattern 'cacheHitUrl|cacheInBackground|prepareAudio|preload' | ForEach-Object { "  $($_.LineNumber): $($_.Line.Trim())" } | Select-Object -First 10
