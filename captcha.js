(function () {
  'use strict';

  var API_BASE = 'https://sukicdn.suki.ing';
  var INDEX_URL = API_BASE + '/index.json';
  var MAX_RETRY = 10;

  var animeData = {};
  var currentMode = 'junior';
  var currentAnimeId = null;
  var currentAnimeName = '';
  var verified = false;
  var verifying = false;
  var puzzleState = null;
  var searchOutsideHandler = null;
  var overlayAnimated = false;

  var $ = function(s, c) { return (c || document).querySelector(s); };
  var $$ = function(s, c) { return Array.prototype.slice.call((c || document).querySelectorAll(s)); };

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function getCdnParam(animeId) {
    var id = parseInt(animeId, 10);
    if (isNaN(id) || id <= 0) return 7;
    if (id <= 399) return 1; if (id <= 749) return 2; if (id <= 999) return 3;
    if (id <= 1999) return 4; if (id <= 5999) return 5; if (id <= 6399) return 6;
    return 7;
  }

  function buildImgUrl(imagePath, animeId) {
    if (!imagePath) return '';
    var path = imagePath;
    if (imagePath.indexOf('http') === 0) {
      try { path = new URL(imagePath).pathname; } catch (e) {}
    }
    var cdn = getCdnParam(animeId);
    var sep = path.indexOf('?') >= 0 ? '&' : '?';
    return API_BASE + path + sep + 'cdn=' + cdn;
  }

  function loadAnimeIndex() {
    return fetch(INDEX_URL).then(function(r) {
      if (!r.ok) throw new Error('load fail');
      return r.json();
    }).then(function(d) { animeData = d; return d; });
  }

  function loadPoints(animeId) {
    var a = animeData[animeId];
    if (!a) return Promise.resolve([]);
    if (a.points && a.points.length) return Promise.resolve(a.points);
    return fetch(buildImgUrl('/pic/data/' + animeId + '/points.json', animeId))
      .then(function(r) { return r.ok ? r.json() : []; })
      .then(function(p) { a.points = Array.isArray(p) ? p : []; return a.points; })
      .catch(function() { a.points = []; return []; });
  }

  function getAnimeList() {
    return Object.keys(animeData).map(function(id) {
      var a = animeData[id];
      return { id: id, name: a.name || '', name_cn: a.name_cn || '' };
    });
  }

  function getRandomAnimeWithMin(count) {
    var pool = Object.keys(animeData).filter(function(id) {
      return animeData[id].points && animeData[id].points.length >= count;
    });
    if (!pool.length) return null;
    var id = pool[Math.floor(Math.random() * pool.length)];
    return { id: id, anime: animeData[id] };
  }

  function pickRandom(arr, n) {
    var valid = arr.filter(function(p) { return p.image; });
    return shuffle(valid).slice(0, Math.min(n, valid.length));
  }

  function pickOthers(excludeId, n) {
    var pool = [];
    var used = {};
    used[excludeId] = true;
    var ids = shuffle(Object.keys(animeData).filter(function(id) { return id !== excludeId; }));
    for (var i = 0; i < ids.length && pool.length < n; i++) {
      var a = animeData[ids[i]];
      if (!a.points || !a.points.length) continue;
      var imgs = a.points.filter(function(p) { return p.image; });
      if (imgs.length && !used[ids[i]]) {
        used[ids[i]] = true;
        pool.push({ image: imgs[Math.floor(Math.random() * imgs.length)].image, _animeId: ids[i] });
      }
    }
    if (pool.length < n) {
      for (var j = 0; j < ids.length && pool.length < n; j++) {
        if (used[ids[j]]) continue;
        var aa = animeData[ids[j]];
        if (!aa.points || !aa.points.length) continue;
        var ii = aa.points.filter(function(p) { return p.image; });
        if (ii.length) {
          used[ids[j]] = true;
          pool.push({ image: ii[Math.floor(Math.random() * ii.length)].image, _animeId: ids[j] });
        }
      }
    }
    return pool;
  }

  function showOverlay() {
    var card = $('.captcha-card');
    if (!overlayAnimated) {
      card.classList.add('animate-in');
      overlayAnimated = true;
    }
    $('#captcha-overlay').classList.add('active');
  }

  function hideOverlay() {
    $('#captcha-overlay').classList.remove('active');
  }

  function setStatus(msg, type) {
    var el = $('#captcha-status-msg');
    el.textContent = msg;
    el.className = 'captcha-status-msg show ' + type;
  }

  function clearStatus() {
    $('#captcha-status-msg').className = 'captcha-status-msg';
  }

  function showLoading(text) {
    $('#captcha-body-content').innerHTML =
      '<div class="captcha-loading">' +
      '<div class="mdui-spinner mdui-spinner-color-pink"></div>' +
      '<div class="captcha-loading-text">' + (text || '加载中...') + '</div></div>';
    if (typeof mdui !== 'undefined' && mdui.mutation) mdui.mutation($('#captcha-body-content'));
  }

  function updateQuestion(h) { $('#captcha-question').innerHTML = h; }
  function getDisplayName(a) { return a.name_cn || a.name || ''; }

  function makePieceStyle(url, idx) {
    var c = idx % 3, r = Math.floor(idx / 3);
    return 'background-image:url(' + url + ');background-size:300% 300%;background-position:' + (c * 50) + '% ' + (r * 50) + '%;';
  }

  function imgOnError(el) {
    el.onerror = null;
    el.src = 'data:image/svg+xml,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect fill="#f0dde6" width="100" height="100"/>' +
      '<text x="50" y="55" text-anchor="middle" fill="#c0a0b0" font-size="11">加载失败</text></svg>');
  }

  function pulseBtn(btn) {
    btn.style.transform = 'scale(0.92)';
    setTimeout(function() { btn.style.transform = ''; }, 120);
  }

  function preloadImg(url, onOk, onErr) {
    var img = new Image();
    img.onload = onOk || function() {};
    img.onerror = onErr || function() {};
    img.src = url;
  }

  /* ======== Mode Tabs ======== */
  function setActiveMode(mode) {
    currentMode = mode;
    verifying = false;
    $$('.captcha-mode-tab').forEach(function(t) {
      t.classList.toggle('active', t.dataset.mode === mode);
    });
    clearStatus();
    window._verifyAction = null;
    puzzleState = null;
    if (mode === 'junior') renderJuniorSearch();
    else if (mode === 'middle') renderMiddleSearch();
    else { showLoading('正在随机抽取番剧...'); setTimeout(renderSeniorChallenge, 300); }
  }

  /* ======== Search ======== */
  function renderSearchBox(searchId, resultsId, onSelect) {
    var body = $('#captcha-body-content');
    body.innerHTML =
      '<div class="captcha-search-box">' +
      '<div class="captcha-search-inner">' +
      '<i class="mdui-icon material-icons captcha-search-icon">search</i>' +
      '<input class="captcha-search-input" id="' + searchId + '" placeholder="搜索番剧名称..." autocomplete="off">' +
      '<div class="captcha-search-results" id="' + resultsId + '"></div>' +
      '</div></div>';

    var input = $('#' + searchId);
    var results = $('#' + resultsId);
    var firstId = null;

    input.addEventListener('input', function() {
      var q = this.value.trim().toLowerCase();
      if (!q) { results.classList.remove('show'); firstId = null; return; }
      var list = getAnimeList().filter(function(a) {
        return a.name.toLowerCase().indexOf(q) >= 0 || a.name_cn.toLowerCase().indexOf(q) >= 0;
      }).slice(0, 10);
      if (!list.length) {
        results.innerHTML = '<div class="captcha-search-item captcha-search-empty">未找到匹配番剧</div>';
        results.classList.add('show');
        firstId = null;
        return;
      }
      firstId = list[0].id;
      results.innerHTML = list.map(function(a, i) {
        return '<div class="captcha-search-item' + (i === 0 ? ' captcha-search-highlight' : '') + '" data-id="' + a.id + '">' +
          '<div class="anime-cn">' + (a.name_cn || a.name) + '</div>' +
          (a.name_cn ? '<div class="anime-jp">' + a.name + '</div>' : '') + '</div>';
      }).join('');
      results.classList.add('show');
    });

    input.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' && firstId) {
        results.classList.remove('show');
        input.value = '';
        onSelect(firstId);
      }
      if (e.key === 'Escape') {
        results.classList.remove('show');
      }
    });

    results.addEventListener('click', function(e) {
      var item = e.target.closest('.captcha-search-item');
      if (!item || !item.dataset.id) return;
      results.classList.remove('show');
      input.value = '';
      onSelect(item.dataset.id);
    });

    if (searchOutsideHandler) document.removeEventListener('click', searchOutsideHandler);
    searchOutsideHandler = function(e) {
      if (!e.target.closest('.captcha-search-inner')) results.classList.remove('show');
    };
    document.addEventListener('click', searchOutsideHandler);
    setTimeout(function() { input.focus(); }, 80);
  }

  /* ======== JUNIOR ======== */
  function renderJuniorSearch() {
    updateQuestion('选择一部番剧开始拼图验证');
    renderSearchBox('junior-search', 'junior-results', function(id) {
      showLoading('加载拼图数据...');
      startPuzzle(id);
    });
  }

  function startPuzzle(animeId) {
    loadPoints(animeId).then(function(points) {
      var valid = points.filter(function(p) { return p.image; });
      if (valid.length < 1) {
        setStatus('该番剧图片不足，无法生成拼图', 'error');
        setTimeout(renderJuniorSearch, 1500);
        return;
      }
      var chosen = valid[Math.floor(Math.random() * valid.length)];
      var anime = animeData[animeId];
      currentAnimeId = animeId;
      currentAnimeName = getDisplayName(anime);

      updateQuestion('将图案拖动到对应的轮廓位置上');

      var imgSrc = buildImgUrl(chosen.image, animeId);
      var missingIdx = Math.floor(Math.random() * 9);
      var body = $('#captcha-body-content');

      body.innerHTML =
        '<div class="captcha-puzzle-area">' +
        '<div class="captcha-puzzle-header">' +
        '<i class="mdui-icon material-icons mdui-text-color-pink" style="font-size:14px;vertical-align:middle;">theaters</i> ' +
        '<span class="captcha-puzzle-anime-name">' + currentAnimeName + '</span>' +
        '</div>' +
        '<div class="captcha-puzzle-drag-source">' +
        '<span class="captcha-puzzle-drag-label"><i class="mdui-icon material-icons" style="font-size:16px;vertical-align:middle;">open_with</i> 拖拽此图案</span>' +
        '<div class="captcha-puzzle-drag-piece" id="drag-piece">' +
        '<div class="puzzle-piece-inner" style="' + makePieceStyle(imgSrc, missingIdx) + '"></div>' +
        '</div></div>' +
        '<div class="captcha-puzzle-grid" id="puzzle-grid"></div>' +
        '<div class="captcha-puzzle-hint">提示：将左侧图案拖入九宫格空缺位置</div>' +
        '</div>';

      puzzleState = { imgSrc: imgSrc, missingIdx: missingIdx };

      var grid = $('#puzzle-grid');
      for (var i = 0; i < 9; i++) {
        var cell = document.createElement('div');
        cell.className = 'captcha-puzzle-cell';
        cell.dataset.index = i;
        if (i === missingIdx) {
          cell.classList.add('empty');
          cell.innerHTML = '<i class="mdui-icon material-icons shadow-icon">image</i>';
        } else {
          cell.classList.add('locked');
          cell.innerHTML = '<div class="puzzle-piece-inner" style="' + makePieceStyle(imgSrc, i) + '"></div>';
        }
        grid.appendChild(cell);
      }

      preloadImg(imgSrc, null, function() {
        setStatus('图片加载失败，请点击刷新重试', 'error');
      });

      initDragAndDrop();
    }).catch(function() {
      setStatus('数据加载失败，请点击刷新重试', 'error');
    });
  }

  function initDragAndDrop() {
    var piece = $('#drag-piece');
    var grid = $('#puzzle-grid');
    var dragging = false, ghost = null, sx = 0, sy = 0;

    function getPos(e) {
      if (e.touches && e.touches.length) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
      return { x: e.clientX, y: e.clientY };
    }

    function onDown(e) {
      if (dragging) return;
      dragging = true;
      e.preventDefault();
      var p = getPos(e), r = piece.getBoundingClientRect();
      sx = p.x - r.left; sy = p.y - r.top;

      ghost = document.createElement('div');
      ghost.className = 'captcha-puzzle-drag-piece ghost';
      ghost.innerHTML = piece.innerHTML;
      ghost.style.width = r.width + 'px';
      ghost.style.height = r.height + 'px';
      ghost.style.left = (p.x - sx) + 'px';
      ghost.style.top = (p.y - sy) + 'px';
      document.body.appendChild(ghost);
      piece.style.opacity = '0.3';

      document.addEventListener('mousemove', onMove, { passive: false });
      document.addEventListener('mouseup', onUp);
      document.addEventListener('touchmove', onMove, { passive: false });
      document.addEventListener('touchend', onUp);
    }

    function onMove(e) {
      if (!dragging || !ghost) return;
      e.preventDefault();
      var p = getPos(e);
      ghost.style.left = (p.x - sx) + 'px';
      ghost.style.top = (p.y - sy) + 'px';

      $$('.captcha-puzzle-cell', grid).forEach(function(c) { c.classList.remove('drop-hover'); });
      var empty = $('.captcha-puzzle-cell.empty', grid);
      if (empty) {
        var r = empty.getBoundingClientRect();
        if (p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) {
          empty.classList.add('drop-hover');
        }
      }
    }

    function onUp(e) {
      if (!dragging) return;
      dragging = false;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.removeEventListener('touchmove', onMove);
      document.removeEventListener('touchend', onUp);

      if (ghost) { document.body.removeChild(ghost); ghost = null; }
      piece.style.opacity = '1';

      $$('.captcha-puzzle-cell', grid).forEach(function(c) { c.classList.remove('drop-hover'); });
      var empty = $('.captcha-puzzle-cell.empty', grid);
      if (!empty) return;

      var p = e.changedTouches ? { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY } : { x: e.clientX, y: e.clientY };
      var r = empty.getBoundingClientRect();

      if (p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) {
        empty.classList.remove('empty');
        empty.classList.add('locked', 'drop-valid');
        empty.innerHTML = '<div class="puzzle-piece-inner" style="' + makePieceStyle(puzzleState.imgSrc, puzzleState.missingIdx) + '"></div>';
        piece.style.display = 'none';
        var hint = $('.captcha-puzzle-hint');
        if (hint) hint.style.display = 'none';
        onVerifySuccess();
      } else {
        empty.classList.add('drop-invalid');
        setTimeout(function() { empty.classList.remove('drop-invalid'); }, 400);
      }
    }

    piece.addEventListener('mousedown', onDown);
    piece.addEventListener('touchstart', onDown, { passive: false });
  }

  /* ======== Image Selection ======== */
  function renderImageSelection(allImages) {
    var body = $('#captcha-body-content');
    var targetCount = allImages.filter(function(i) { return i.isTarget; }).length;

    var counterHtml = '<div class="captcha-select-counter" id="select-counter">' +
      '<i class="mdui-icon material-icons" style="font-size:14px;vertical-align:middle;">check_circle</i> ' +
      '已选 <span class="counter-current">0</span> / <span class="counter-total">' + targetCount + '</span></div>';

    var gridHtml = allImages.map(function(img, i) {
      return '<div class="captcha-image-cell" data-index="' + i + '" data-target="' + img.isTarget + '">' +
        '<img src="' + img.src + '" alt="图片' + (i + 1) + '" loading="lazy" onerror="window._imgErr(this)">' +
        '<div class="check-mark"><i class="mdui-icon material-icons">check</i></div>' +
        '<div class="cell-index">' + (i + 1) + '</div>' +
        '<div class="cell-loading"><div class="cell-loading-spinner"></div></div></div>';
    }).join('');

    body.innerHTML = counterHtml + '<div class="captcha-image-grid">' + gridHtml + '</div>';

    $$('.captcha-image-cell img', body).forEach(function(img) {
      if (img.complete) {
        var cl = img.closest('.captcha-image-cell');
        if (cl) cl.classList.add('loaded');
      } else {
        img.addEventListener('load', function() {
          var cl = this.closest('.captcha-image-cell');
          if (cl) cl.classList.add('loaded');
        });
        img.addEventListener('error', function() {
          var cl = this.closest('.captcha-image-cell');
          if (cl) cl.classList.add('loaded');
        });
      }
    });

    var selectedSet = new Set();
    var counter = $('#select-counter');
    var counterCurrent = counter.querySelector('.counter-current');

    $$('.captcha-image-cell', body).forEach(function(cell) {
      cell.addEventListener('click', function() {
        if (verifying) return;
        var idx = parseInt(this.dataset.index);
        if (selectedSet.has(idx)) {
          selectedSet.delete(idx);
          this.classList.remove('selected');
        } else {
          selectedSet.add(idx);
          this.classList.add('selected');
        }
        counterCurrent.textContent = selectedSet.size;
        if (selectedSet.size === targetCount) {
          counter.classList.add('ready');
        } else {
          counter.classList.remove('ready');
        }
      });
    });

    window._verifyAction = function() {
      if (selectedSet.size === 0) {
        setStatus('请先选择图片', 'info');
        setTimeout(clearStatus, 1500);
        return;
      }
      if (verifying) return;
      verifying = true;

      var cells = $$('.captcha-image-cell', body);
      var correct = true;
      cells.forEach(function(cell) {
        if ((cell.dataset.target === 'true') !== cell.classList.contains('selected')) correct = false;
      });
      if (correct) {
        onVerifySuccess();
      } else {
        setStatus('验证失败，请重新选择', 'error');
        setTimeout(function() {
          clearStatus();
          verifying = false;
          selectedSet.clear();
          cells.forEach(function(c) { c.classList.remove('selected'); });
          counterCurrent.textContent = '0';
          counter.classList.remove('ready');
        }, 1500);
      }
    };
  }

  /* ======== MIDDLE ======== */
  function renderMiddleSearch() {
    updateQuestion('选择一部番剧开始识图验证');
    renderSearchBox('middle-search', 'middle-results', function(id) {
      showLoading('加载识图数据...');
      startMiddleChallenge(id);
    });
  }

  function startMiddleChallenge(animeId) {
    loadPoints(animeId).then(function(points) {
      var anime = animeData[animeId];
      var displayName = getDisplayName(anime);
      currentAnimeId = animeId;
      currentAnimeName = displayName;

      var targets = pickRandom(points, 5);
      if (targets.length < 5) {
        setStatus('该番剧图片不足5张，请选择其他番剧', 'error');
        setTimeout(renderMiddleSearch, 1500);
        return;
      }
      var others = pickOthers(animeId, 4);
      if (others.length < 4) {
        setStatus('数据不足，请重试', 'error');
        setTimeout(renderMiddleSearch, 1500);
        return;
      }

      var all = shuffle(
        targets.map(function(p) { return { src: buildImgUrl(p.image, animeId), isTarget: true }; })
        .concat(others.map(function(p) { return { src: buildImgUrl(p.image, p._animeId), isTarget: false }; }))
      );

      updateQuestion('请勾选所有<span class="anime-name-highlight"> ' + displayName + ' </span>的圣地巡礼实景图片');
      renderImageSelection(all);
    }).catch(function() {
      setStatus('数据加载失败，请重试', 'error');
    });
  }

  /* ======== SENIOR ======== */
  function renderSeniorChallenge(retry) {
    retry = retry || 0;
    if (retry >= MAX_RETRY) { setStatus('数据加载失败，请刷新重试', 'error'); return; }

    var result = getRandomAnimeWithMin(4);
    if (!result) { setStatus('数据加载失败，请刷新重试', 'error'); return; }

    var animeId = result.id, anime = result.anime;
    var displayName = getDisplayName(anime);
    currentAnimeId = animeId;
    currentAnimeName = displayName;

    var pp = (anime.points && anime.points.length) ? Promise.resolve(anime.points) : loadPoints(animeId);
    pp.then(function(points) {
      var targets = pickRandom(points, 4);
      if (targets.length < 4) { setTimeout(function() { renderSeniorChallenge(retry + 1); }, 100); return; }
      var others = pickOthers(animeId, 5);
      if (others.length < 5) { setTimeout(function() { renderSeniorChallenge(retry + 1); }, 100); return; }

      var all = shuffle(
        targets.map(function(p) { return { src: buildImgUrl(p.image, animeId), isTarget: true }; })
        .concat(others.map(function(p) { return { src: buildImgUrl(p.image, p._animeId), isTarget: false }; }))
      );

      updateQuestion('请勾选全部<span class="anime-name-highlight"> ' + displayName + ' </span>的圣地巡礼实景截图');
      renderImageSelection(all);
    }).catch(function() {
      setStatus('数据加载失败，请重试', 'error');
    });
  }

  /* ======== Verify ======== */
  function onVerifySuccess() {
    verified = true;
    verifying = false;
    setStatus('验证通过！感谢您的配合', 'success');

    if (typeof mdui !== 'undefined' && mdui.snackbar) {
      mdui.snackbar({ message: '验证通过！', timeout: 1500, position: 'top' });
    }

    var vi = $('#captcha-verify-indicator');
    vi.classList.add('verified');
    vi.innerHTML = '<i class="mdui-icon material-icons" style="color:#4caf50;font-size:28px;">check_circle</i>';

    var ind = $('#captcha-overlay-indicator');
    ind.innerHTML = '<i class="mdui-icon material-icons" style="color:#4caf50;font-size:16px;vertical-align:middle;">check_circle</i> 已验证';
    ind.className = 'mdui-text-color-green';

    setTimeout(hideOverlay, 1200);
  }

  function resetCaptcha() {
    verified = false;
    verifying = false;
    clearStatus();
    window._verifyAction = null;
    puzzleState = null;

    var vi = $('#captcha-verify-indicator');
    vi.classList.remove('verified');
    vi.innerHTML =
      '<svg viewBox="0 0 36 36" fill="none">' +
      '<path d="M18 3C10.82 3 5 8.82 5 16c0 4.97 2.83 9.31 7 11.47V33c0 .55.45 1 1 1h10c.55 0 1-.45 1-1v-5.53c4.17-2.16 7-6.5 7-11.47 0-7.18-5.82-13-13-13z" fill="#f8c8e0"/>' +
      '<path d="M14 14.5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5V20h-1.5v-5.5c0-.55-.45-1-1-1s-1 .45-1 1V20H14v-5.5z" fill="#d4618c"/></svg>';

    var ind = $('#captcha-overlay-indicator');
    ind.textContent = '';
    ind.className = 'mdui-text-color-theme-hint';

    setActiveMode(currentMode);
  }

  /* ======== Init ======== */
  function init() {
    window._imgErr = imgOnError;

    showLoading('加载番剧数据...');
    loadAnimeIndex().then(function() {
      setActiveMode('junior');
    }).catch(function() {
      setStatus('数据加载失败，请刷新重试', 'error');
    });

    $$('.captcha-mode-tab').forEach(function(tab) {
      tab.addEventListener('click', function() {
        pulseBtn(this);
        setActiveMode(this.dataset.mode);
      });
    });

    $('#captcha-refresh').addEventListener('click', function() {
      pulseBtn(this);
      resetCaptcha();
    });

    $('#captcha-close').addEventListener('click', hideOverlay);

    $('#captcha-skip').addEventListener('click', function() {
      pulseBtn(this);
      if (window._verifyAction) {
        window._verifyAction();
      } else {
        var tip = currentMode === 'junior' ? '请先选择番剧并完成拼图' : '请先选择番剧';
        setStatus(tip, 'info');
        setTimeout(clearStatus, 1500);
      }
    });

    $('#captcha-overlay').addEventListener('click', function(e) {
      if (e.target === this) hideOverlay();
    });

    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape' && $('#captcha-overlay').classList.contains('active')) {
        hideOverlay();
      }
    });

    $('#captcha-menu-btn').addEventListener('click', function() {
      pulseBtn(this);
      if (typeof mdui !== 'undefined' && mdui.dialog) {
        mdui.dialog({
          title: '验证说明',
          content:
            '<div style="font-size:13px;line-height:2;color:#555;">' +
            '<p><b><i class="mdui-icon material-icons" style="font-size:16px;vertical-align:middle;">extension</i> 小资历</b>：拖拽拼图碎片到正确位置</p>' +
            '<p><b><i class="mdui-icon material-icons" style="font-size:16px;vertical-align:middle;">panorama</i> 中资历</b>：根据番剧名勾选正确的巡礼实拍</p>' +
            '<p><b><i class="mdui-icon material-icons" style="font-size:16px;vertical-align:middle;">psychology</i> 老资历</b>：盲选识别随机番剧的巡礼实拍</p>' +
            '<p style="font-size:12px;color:#999;margin-top:8px;">中/老资历需勾选正确数量后点"验证"按钮</p>' +
            '</div>',
          buttons: [{ text: '知道了' }],
          history: false
        });
      }
    });
  }

  window.showCaptcha = function() {
    showOverlay();
    if (!verified) setActiveMode(currentMode);
  };

  document.addEventListener('DOMContentLoaded', init);
})();
