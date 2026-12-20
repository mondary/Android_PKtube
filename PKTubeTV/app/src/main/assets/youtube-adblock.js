// lib/blocklist.ts
var BLOCKLIST_SCHEMA_VERSION = 1;
var alphabet = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ";
var createId = (size = 8) => {
  let value = "";
  for (let index = 0;index < size; index += 1) {
    value += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return value;
};
var normalizeBlocklistValue = (value) => {
  return value.trim().replace(/^https?:\/\/(www\.|m\.)?youtube\.com\//i, "").replace(/^\/+/, "").replace(/^(c|channel|user)\//i, "").replace(/^\/+/, "").replace(/^@+/, "").replace(/\s+/g, " ").toLocaleLowerCase();
};
var blocklistChannelMatches = (text, entries) => {
  if (!text) {
    return false;
  }
  const normalized = normalizeBlocklistValue(text);
  if (!normalized) {
    return false;
  }
  return getEnabledBlocklistValues(entries).some((value) => normalized === value);
};
var blocklistChannelsMatch = (texts, entries) => {
  return texts.some((text) => blocklistChannelMatches(text, entries));
};
var createBlocklistEntry = (value, existing) => {
  const normalized = normalizeBlocklistValue(value);
  if (!normalized) {
    return null;
  }
  return {
    id: typeof existing?.id === "string" && existing.id ? existing.id : createId(),
    value: normalized,
    enabled: typeof existing?.enabled === "boolean" ? existing.enabled : true,
    createdAt: typeof existing?.createdAt === "number" ? existing.createdAt : Date.now()
  };
};
var normalizeEntries = (entries) => {
  const seen = new Set;
  const normalized = [];
  for (const item of entries || []) {
    const entry = typeof item === "string" ? createBlocklistEntry(item) : createBlocklistEntry(item.value || "", item);
    if (!entry || seen.has(entry.value)) {
      continue;
    }
    seen.add(entry.value);
    normalized.push(entry);
  }
  return normalized;
};
var normalizeBlocklist = (data) => ({
  schemaVersion: BLOCKLIST_SCHEMA_VERSION,
  channels: normalizeEntries(data?.channels),
  keywords: normalizeEntries(data?.keywords)
});
var getEnabledBlocklistValues = (entries) => entries.filter((entry) => entry.enabled).map((entry) => entry.value);
var blocklistTextMatches = (text, entries) => {
  if (!text) {
    return false;
  }
  const normalized = normalizeBlocklistValue(text);
  if (!normalized) {
    return false;
  }
  return getEnabledBlocklistValues(entries).some((value) => normalized.includes(value));
};
var blocklistTextsMatch = (texts, entries) => {
  return texts.some((text) => blocklistTextMatches(text, entries));
};

// lib/intercept.ts
var keys = ["adBreakHeartbeatParams", "adPlacements", "adSlots", "playerAds"];
var RE_INTERCEPT = new RegExp("^/youtubei/v1/(browse|get_watch|next|player|reel|search)");
var blocksAds = (options) => options.blockAds !== false;
function transformGetWatchResponse(text, options = {}) {
  const data = JSON.parse(text);
  for (const entry of data) {
    if (entry.playerResponse)
      filterPlayerResponse(entry.playerResponse, options);
  }
  rewriteOriginalTitles(data, options);
  return JSON.stringify(data);
}
function stripAdKeys(data) {
  keys.forEach((key) => delete data[key]);
  return data;
}
function filterPlayerResponse(data, options = {}) {
  if (blocksAds(options)) {
    stripAdKeys(data);
  }
  applyPlayerResponseOriginalTitle(data, options);
  rewriteOriginalTitles(data, options);
  return data;
}
function transformPlayerResponse(text, _blocklist, options = {}) {
  return JSON.stringify(filterPlayerResponse(JSON.parse(text), options));
}
function transformSearchResponse(text, blocklist, options = {}) {
  const data = JSON.parse(text);
  const hideShorts = options.hideShorts !== false;
  rewriteOriginalTitles(data, options);
  const sectionListRenderer = data.contents?.sectionListRenderer || data.contents?.twoColumnSearchResultsRenderer?.primaryContents.sectionListRenderer;
  const itemSectionRenderer = sectionListRenderer?.contents[0].itemSectionRenderer || data.onResponseReceivedCommands?.[0].appendContinuationItemsAction?.continuationItems?.[0].itemSectionRenderer;
  if (itemSectionRenderer) {
    itemSectionRenderer.contents = itemSectionRenderer.contents.map((x) => transformSectionListItem(x, blocklist, hideShorts)).filter(Boolean);
  }
  filterListResponse(data, blocklist, { ...options, hideShorts });
  return JSON.stringify(data);
}
function transformBrowseResponse(text, blocklist, options = {}) {
  const data = JSON.parse(text);
  rewriteOriginalTitles(data, options);
  filterListResponse(data, blocklist, options);
  return JSON.stringify(data);
}
function transformReelResponse(text, blocklist, options = {}) {
  const data = JSON.parse(text);
  if (blocksAds(options) && data?.playerResponse && typeof data.playerResponse === "object") {
    stripAdKeys(data.playerResponse);
  }
  rewriteOriginalTitles(data, options);
  filterListResponse(data, blocklist, options);
  return JSON.stringify(data);
}
function transformSectionListItem(item, blocklist, hideShorts) {
  if (hideShorts && isShortsItem(item)) {
    return;
  }
  if (itemMatchesBlocklist(item, blocklist)) {
    return;
  }
  return item;
}
function filterListResponse(data, blocklist, options = {}) {
  if (!data || typeof data !== "object") {
    return;
  }
  const dropAds = blocksAds(options);
  for (const key of Object.keys(data)) {
    const value = data[key];
    if (Array.isArray(value)) {
      data[key] = value.filter((item) => !(dropAds && isAdItem(item)) && !(options.hideShorts && isShortsItem(item)) && !itemMatchesBlocklist(item, blocklist));
      data[key].forEach((item) => filterListResponse(item, blocklist, options));
    } else if (value && typeof value === "object") {
      filterListResponse(value, blocklist, options);
    }
  }
}
function isShortsItem(item) {
  if (!item || typeof item !== "object")
    return false;
  const candidates = [item, item.richItemRenderer?.content, item.richSectionRenderer?.content].filter(Boolean);
  return candidates.some((card) => {
    if (card.reelShelfRenderer || card.reelItemRenderer || card.shortsLockupViewModel || card.shortsShelfViewModel) {
      return true;
    }
    if (card.richShelfRenderer?.isShorts)
      return true;
    if (card.gridShelfViewModel?.contents?.some((child) => child.shortsLockupViewModel))
      return true;
    const renderer = card.videoWithContextRenderer || card.videoRenderer || card.compactVideoRenderer || card.gridVideoRenderer || card.lockupViewModel;
    const endpoint = renderer?.navigationEndpoint || renderer?.onTap?.innertubeCommand || renderer?.rendererContext?.commandContext?.onTap?.innertubeCommand;
    const url = endpoint?.commandMetadata?.webCommandMetadata?.url;
    return Boolean(endpoint?.reelWatchEndpoint || typeof url === "string" && /^\/shorts(?:\/|\?|$)/.test(url));
  });
}
var AD_RENDERER_KEYS = [
  "adSlotRenderer",
  "adsEngagementPanelRenderer",
  "bannerPromoRenderer",
  "brandVideoShelfRenderer",
  "brandVideoSingletonRenderer",
  "carouselAdRenderer",
  "compactPromotedItemRenderer",
  "compactPromotedVideoRenderer",
  "displayAdRenderer",
  "inFeedAdLayoutRenderer",
  "mealbarPromoRenderer",
  "primetimePromoRenderer",
  "promotedSparklesTextSearchRenderer",
  "promotedSparklesWebRenderer",
  "promotedVideoRenderer",
  "searchPyvRenderer",
  "statementBannerRenderer"
];
function isAdItem(item) {
  if (!item || typeof item !== "object") {
    return false;
  }
  if (item.command?.reelWatchEndpoint?.adClientParams?.isAd) {
    return true;
  }
  const candidates = [
    item,
    item.richItemRenderer?.content,
    item.richSectionRenderer?.content,
    item.itemSectionRenderer?.contents?.length === 1 ? item.itemSectionRenderer.contents[0] : undefined
  ].filter(Boolean);
  return candidates.some((candidate) => AD_RENDERER_KEYS.some((key) => candidate[key]));
}
function itemMatchesBlocklist(item, blocklist) {
  const normalized = normalizeBlocklist(blocklist);
  if (!normalized.channels.length && !normalized.keywords.length) {
    return false;
  }
  return getDirectRenderers(item).some((renderer) => rendererMatchesBlocklist(renderer, normalized));
}
function getDirectRenderers(item) {
  if (!item || typeof item !== "object") {
    return [];
  }
  const renderers = [
    item.videoRenderer,
    item.compactVideoRenderer,
    item.gridVideoRenderer,
    item.videoWithContextRenderer,
    item.reelItemRenderer,
    item.lockupViewModel,
    item.richItemRenderer?.content?.videoRenderer,
    item.richItemRenderer?.content?.lockupViewModel
  ].filter(Boolean);
  return renderers.length ? renderers : [];
}
function rendererMatchesBlocklist(renderer, blocklist) {
  const titleTexts = extractTitleTexts(renderer);
  const channelTexts = extractChannelTexts(renderer);
  return blocklistTextsMatch(titleTexts, blocklist.keywords) || blocklistChannelsMatch(channelTexts, blocklist.channels);
}
function extractTitleTexts(renderer) {
  return [
    textFromNode(renderer?.title),
    textFromNode(renderer?.headline),
    renderer?.metadata?.lockupMetadataViewModel?.title?.content
  ].filter(Boolean);
}
function findBrowseEndpoints(node, results = {
  ids: new Set,
  urls: new Set,
  names: new Set
}) {
  if (!node || typeof node !== "object") {
    return results;
  }
  if (node.browseEndpoint) {
    const { browseId, canonicalBaseUrl } = node.browseEndpoint;
    if (typeof browseId === "string" && browseId) {
      results.ids.add(browseId);
    }
    if (typeof canonicalBaseUrl === "string" && canonicalBaseUrl) {
      results.urls.add(canonicalBaseUrl);
    }
  }
  if (typeof node.text === "string" && node.text && node.navigationEndpoint?.browseEndpoint) {
    results.names.add(node.text);
  }
  for (const key of Object.keys(node)) {
    findBrowseEndpoints(node[key], results);
  }
  return results;
}
function extractChannelTexts(renderer) {
  const endpoints = findBrowseEndpoints(renderer);
  const texts = [
    ...endpoints.names,
    ...endpoints.urls,
    ...endpoints.ids
  ];
  if (texts.length === 0) {
    return [
      textFromNode(renderer?.ownerText),
      textFromNode(renderer?.shortBylineText),
      textFromNode(renderer?.longBylineText),
      textFromNode(renderer?.owner?.videoOwnerRenderer?.title),
      renderer?.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl,
      renderer?.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId,
      renderer?.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl,
      renderer?.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId,
      renderer?.metadata?.lockupMetadataViewModel?.metadata?.content,
      renderer?.contentMetadata?.runs?.map((run) => run?.text).join(" ")
    ].filter(Boolean);
  }
  return texts;
}
function textFromNode(node) {
  if (!node) {
    return "";
  }
  if (typeof node === "string") {
    return node;
  }
  if (typeof node.simpleText === "string") {
    return node.simpleText;
  }
  if (typeof node.content === "string") {
    return node.content;
  }
  if (Array.isArray(node.runs)) {
    return node.runs.map((run) => run?.text || "").join("");
  }
  return "";
}
function applyPlayerResponseOriginalTitle(data, options) {
  if (!options.showOriginalVideoTitle) {
    return;
  }
  const originalTitle = textFromNode(data?.videoDetails?.title);
  if (!originalTitle) {
    return;
  }
  setTextNode(data?.microformat?.playerMicroformatRenderer?.title, originalTitle);
  setTextNode(data?.videoDetails?.title, originalTitle);
}
function rewriteOriginalTitles(data, options) {
  if (!options.showOriginalVideoTitle || !data || typeof data !== "object") {
    return;
  }
  walk(data, (node) => {
    for (const renderer of getDirectRenderers(node)) {
      rewriteRendererTitle(renderer);
    }
    rewriteRendererTitle(node);
  });
}
function walk(node, visit) {
  if (!node || typeof node !== "object") {
    return;
  }
  visit(node);
  if (Array.isArray(node)) {
    node.forEach((item) => walk(item, visit));
    return;
  }
  for (const key of Object.keys(node)) {
    walk(node[key], visit);
  }
}
function rewriteRendererTitle(renderer) {
  if (!renderer || typeof renderer !== "object") {
    return;
  }
  const originalTitle = getOriginalTitle(renderer);
  if (!originalTitle) {
    return;
  }
  setTextNode(renderer.title, originalTitle);
  setTextNode(renderer.headline, originalTitle);
  setTextNode(renderer.metadata?.lockupMetadataViewModel?.title, originalTitle);
}
function getOriginalTitle(renderer) {
  return [
    renderer.originalTitle,
    renderer.untranslatedTitle,
    renderer.untranslatedVideoTitle,
    renderer.title?.originalTitle,
    renderer.title?.untranslatedTitle,
    renderer.headline?.originalTitle,
    renderer.metadata?.lockupMetadataViewModel?.originalTitle,
    renderer.metadata?.lockupMetadataViewModel?.title?.originalTitle
  ].map(textFromNode).find(Boolean) || "";
}
function setTextNode(node, text) {
  if (!node || typeof node !== "object") {
    return;
  }
  if (typeof node.simpleText === "string") {
    node.simpleText = text;
  }
  if (typeof node.content === "string") {
    node.content = text;
  }
  if (Array.isArray(node.runs) && node.runs.length) {
    node.runs.forEach((run, index) => {
      if (run && typeof run === "object" && typeof run.text === "string") {
        run.text = index === 0 ? text : "";
      }
    });
  }
}

// lib/watch-response-stream.ts
function transformWatchResponseStream(body, transform) {
  const decoder = new TextDecoder;
  const encoder = new TextEncoder;
  let buffer = "";
  let scan = 0;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let entryStart = -1;
  const consume = (controller) => {
    for (;scan < buffer.length; scan++) {
      const char = buffer[scan];
      if (entryStart < 0) {
        if (/\s|\[|\]|,/.test(char)) {
          controller.enqueue(encoder.encode(char));
          continue;
        }
        if (char !== "{")
          throw new Error("Unexpected get_watch array entry");
        entryStart = scan;
        depth = 1;
        continue;
      }
      if (inString) {
        if (escaped)
          escaped = false;
        else if (char === "\\")
          escaped = true;
        else if (char === '"')
          inString = false;
      } else if (char === '"')
        inString = true;
      else if (char === "{" || char === "[")
        depth++;
      else if (char === "}" || char === "]") {
        if (--depth === 0) {
          const result = transform(`[${buffer.slice(entryStart, scan + 1)}]`);
          controller.enqueue(encoder.encode(result.slice(1, -1)));
          entryStart = -1;
        }
      }
    }
    if (entryStart < 0) {
      buffer = "";
      scan = 0;
    } else if (entryStart > 0) {
      buffer = buffer.slice(entryStart);
      scan -= entryStart;
      entryStart = 0;
    }
  };
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      consume(controller);
    },
    flush(controller) {
      buffer += decoder.decode();
      consume(controller);
      if (entryStart >= 0)
        throw new Error("Incomplete get_watch array entry");
    }
  }));
}

// node_modules/fflate/esm/browser.js
var u8 = Uint8Array;
var u16 = Uint16Array;
var i32 = Int32Array;
var fleb = new u8([0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0, 0, 0, 0]);
var fdeb = new u8([0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13, 0, 0]);
var clim = new u8([16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15]);
var freb = function(eb, start) {
  var b = new u16(31);
  for (var i = 0;i < 31; ++i) {
    b[i] = start += 1 << eb[i - 1];
  }
  var r = new i32(b[30]);
  for (var i = 1;i < 30; ++i) {
    for (var j = b[i];j < b[i + 1]; ++j) {
      r[j] = j - b[i] << 5 | i;
    }
  }
  return { b, r };
};
var _a = freb(fleb, 2);
var fl = _a.b;
var revfl = _a.r;
fl[28] = 258, revfl[258] = 28;
var _b = freb(fdeb, 0);
var fd = _b.b;
var revfd = _b.r;
var rev = new u16(32768);
for (i = 0;i < 32768; ++i) {
  x = (i & 43690) >> 1 | (i & 21845) << 1;
  x = (x & 52428) >> 2 | (x & 13107) << 2;
  x = (x & 61680) >> 4 | (x & 3855) << 4;
  rev[i] = ((x & 65280) >> 8 | (x & 255) << 8) >> 1;
}
var x;
var i;
var hMap = function(cd, mb, r) {
  var s = cd.length;
  var i = 0;
  var l = new u16(mb);
  for (;i < s; ++i) {
    if (cd[i])
      ++l[cd[i] - 1];
  }
  var le = new u16(mb);
  for (i = 1;i < mb; ++i) {
    le[i] = le[i - 1] + l[i - 1] << 1;
  }
  var co;
  if (r) {
    co = new u16(1 << mb);
    var rvb = 15 - mb;
    for (i = 0;i < s; ++i) {
      if (cd[i]) {
        var sv = i << 4 | cd[i];
        var r_1 = mb - cd[i];
        var v = le[cd[i] - 1]++ << r_1;
        for (var m = v | (1 << r_1) - 1;v <= m; ++v) {
          co[rev[v] >> rvb] = sv;
        }
      }
    }
  } else {
    co = new u16(s);
    for (i = 0;i < s; ++i) {
      if (cd[i]) {
        co[i] = rev[le[cd[i] - 1]++] >> 15 - cd[i];
      }
    }
  }
  return co;
};
var flt = new u8(288);
for (i = 0;i < 144; ++i)
  flt[i] = 8;
var i;
for (i = 144;i < 256; ++i)
  flt[i] = 9;
var i;
for (i = 256;i < 280; ++i)
  flt[i] = 7;
var i;
for (i = 280;i < 288; ++i)
  flt[i] = 8;
var i;
var fdt = new u8(32);
for (i = 0;i < 32; ++i)
  fdt[i] = 5;
var i;
var flm = /* @__PURE__ */ hMap(flt, 9, 0);
var flrm = /* @__PURE__ */ hMap(flt, 9, 1);
var fdm = /* @__PURE__ */ hMap(fdt, 5, 0);
var fdrm = /* @__PURE__ */ hMap(fdt, 5, 1);
var max = function(a) {
  var m = a[0];
  for (var i = 1;i < a.length; ++i) {
    if (a[i] > m)
      m = a[i];
  }
  return m;
};
var bits = function(d, p, m) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8) >> (p & 7) & m;
};
var bits16 = function(d, p) {
  var o = p / 8 | 0;
  return (d[o] | d[o + 1] << 8 | d[o + 2] << 16) >> (p & 7);
};
var shft = function(p) {
  return (p + 7) / 8 | 0;
};
var slc = function(v, s, e) {
  if (s == null || s < 0)
    s = 0;
  if (e == null || e > v.length)
    e = v.length;
  return new u8(v.subarray(s, e));
};
var ec = [
  "unexpected EOF",
  "invalid block type",
  "invalid length/literal",
  "invalid distance",
  "stream finished",
  "no stream handler",
  ,
  "no callback",
  "invalid UTF-8 data",
  "extra field too long",
  "date not in range 1980-2099",
  "filename too long",
  "stream finishing",
  "invalid zip data"
];
var err = function(ind, msg, nt) {
  var e = new Error(msg || ec[ind]);
  e.code = ind;
  if (Error.captureStackTrace)
    Error.captureStackTrace(e, err);
  if (!nt)
    throw e;
  return e;
};
var inflt = function(dat, st, buf, dict) {
  var sl = dat.length, dl = dict ? dict.length : 0;
  if (!sl || st.f && !st.l)
    return buf || new u8(0);
  var noBuf = !buf;
  var resize = noBuf || st.i != 2;
  var noSt = st.i;
  if (noBuf)
    buf = new u8(sl * 3);
  var cbuf = function(l) {
    var bl = buf.length;
    if (l > bl) {
      var nbuf = new u8(Math.max(bl * 2, l));
      nbuf.set(buf);
      buf = nbuf;
    }
  };
  var final = st.f || 0, pos = st.p || 0, bt = st.b || 0, { l: lm, d: dm, m: lbt, n: dbt } = st;
  var tbts = sl * 8;
  do {
    if (!lm) {
      final = bits(dat, pos, 1);
      var type = bits(dat, pos + 1, 3);
      pos += 3;
      if (!type) {
        var s = shft(pos) + 4, l = dat[s - 4] | dat[s - 3] << 8, t = s + l;
        if (t > sl) {
          if (noSt)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + l);
        buf.set(dat.subarray(s, t), bt);
        st.b = bt += l, st.p = pos = t * 8, st.f = final;
        continue;
      } else if (type == 1)
        lm = flrm, dm = fdrm, lbt = 9, dbt = 5;
      else if (type == 2) {
        var hLit = bits(dat, pos, 31) + 257, hcLen = bits(dat, pos + 10, 15) + 4;
        var tl = hLit + bits(dat, pos + 5, 31) + 1;
        pos += 14;
        var ldt = new u8(tl);
        var clt = new u8(19);
        for (var i = 0;i < hcLen; ++i) {
          clt[clim[i]] = bits(dat, pos + i * 3, 7);
        }
        pos += hcLen * 3;
        var clb = max(clt), clbmsk = (1 << clb) - 1;
        var clm = hMap(clt, clb, 1);
        for (var i = 0;i < tl; ) {
          var r = clm[bits(dat, pos, clbmsk)];
          pos += r & 15;
          var s = r >> 4;
          if (s < 16) {
            ldt[i++] = s;
          } else {
            var c = 0, n = 0;
            if (s == 16)
              n = 3 + bits(dat, pos, 3), pos += 2, c = ldt[i - 1];
            else if (s == 17)
              n = 3 + bits(dat, pos, 7), pos += 3;
            else if (s == 18)
              n = 11 + bits(dat, pos, 127), pos += 7;
            while (n--)
              ldt[i++] = c;
          }
        }
        var lt = ldt.subarray(0, hLit), dt = ldt.subarray(hLit);
        lbt = max(lt);
        dbt = max(dt);
        lm = hMap(lt, lbt, 1);
        dm = hMap(dt, dbt, 1);
      } else
        err(1);
      if (pos > tbts) {
        if (noSt)
          err(0);
        break;
      }
    }
    if (resize)
      cbuf(bt + 131072);
    var lms = (1 << lbt) - 1, dms = (1 << dbt) - 1;
    var lpos = pos;
    for (;; lpos = pos) {
      var c = lm[bits16(dat, pos) & lms], sym = c >> 4;
      pos += c & 15;
      if (pos > tbts) {
        if (noSt)
          err(0);
        break;
      }
      if (!c)
        err(2);
      if (sym < 256)
        buf[bt++] = sym;
      else if (sym == 256) {
        lpos = pos, lm = null;
        break;
      } else {
        var add = sym - 254;
        if (sym > 264) {
          var i = sym - 257, b = fleb[i];
          add = bits(dat, pos, (1 << b) - 1) + fl[i];
          pos += b;
        }
        var d = dm[bits16(dat, pos) & dms], dsym = d >> 4;
        if (!d)
          err(3);
        pos += d & 15;
        var dt = fd[dsym];
        if (dsym > 3) {
          var b = fdeb[dsym];
          dt += bits16(dat, pos) & (1 << b) - 1, pos += b;
        }
        if (pos > tbts) {
          if (noSt)
            err(0);
          break;
        }
        if (resize)
          cbuf(bt + 131072);
        var end = bt + add;
        if (bt < dt) {
          var shift = dl - dt, dend = Math.min(dt, end);
          if (shift + bt < 0)
            err(3);
          for (;bt < dend; ++bt)
            buf[bt] = dict[shift + bt];
        }
        for (;bt < end; ++bt)
          buf[bt] = buf[bt - dt];
      }
    }
    st.l = lm, st.p = lpos, st.b = bt, st.f = final;
    if (lm)
      final = 1, st.m = lbt, st.d = dm, st.n = dbt;
  } while (!final);
  return bt != buf.length && noBuf ? slc(buf, 0, bt) : buf.subarray(0, bt);
};
var wbits = function(d, p, v) {
  v <<= p & 7;
  var o = p / 8 | 0;
  d[o] |= v;
  d[o + 1] |= v >> 8;
};
var wbits16 = function(d, p, v) {
  v <<= p & 7;
  var o = p / 8 | 0;
  d[o] |= v;
  d[o + 1] |= v >> 8;
  d[o + 2] |= v >> 16;
};
var hTree = function(d, mb) {
  var t = [];
  for (var i = 0;i < d.length; ++i) {
    if (d[i])
      t.push({ s: i, f: d[i] });
  }
  var s = t.length;
  var t2 = t.slice();
  if (!s)
    return { t: et, l: 0 };
  if (s == 1) {
    var v = new u8(t[0].s + 1);
    v[t[0].s] = 1;
    return { t: v, l: 1 };
  }
  t.sort(function(a, b) {
    return a.f - b.f;
  });
  t.push({ s: -1, f: 25001 });
  var l = t[0], r = t[1], i0 = 0, i1 = 1, i2 = 2;
  t[0] = { s: -1, f: l.f + r.f, l, r };
  while (i1 != s - 1) {
    l = t[t[i0].f < t[i2].f ? i0++ : i2++];
    r = t[i0 != i1 && t[i0].f < t[i2].f ? i0++ : i2++];
    t[i1++] = { s: -1, f: l.f + r.f, l, r };
  }
  var maxSym = t2[0].s;
  for (var i = 1;i < s; ++i) {
    if (t2[i].s > maxSym)
      maxSym = t2[i].s;
  }
  var tr = new u16(maxSym + 1);
  var mbt = ln(t[i1 - 1], tr, 0);
  if (mbt > mb) {
    var i = 0, dt = 0;
    var lft = mbt - mb, cst = 1 << lft;
    t2.sort(function(a, b) {
      return tr[b.s] - tr[a.s] || a.f - b.f;
    });
    for (;i < s; ++i) {
      var i2_1 = t2[i].s;
      if (tr[i2_1] > mb) {
        dt += cst - (1 << mbt - tr[i2_1]);
        tr[i2_1] = mb;
      } else
        break;
    }
    dt >>= lft;
    while (dt > 0) {
      var i2_2 = t2[i].s;
      if (tr[i2_2] < mb)
        dt -= 1 << mb - tr[i2_2]++ - 1;
      else
        ++i;
    }
    for (;i >= 0 && dt; --i) {
      var i2_3 = t2[i].s;
      if (tr[i2_3] == mb) {
        --tr[i2_3];
        ++dt;
      }
    }
    mbt = mb;
  }
  return { t: new u8(tr), l: mbt };
};
var ln = function(n, l, d) {
  return n.s == -1 ? Math.max(ln(n.l, l, d + 1), ln(n.r, l, d + 1)) : l[n.s] = d;
};
var lc = function(c) {
  var s = c.length;
  while (s && !c[--s])
    ;
  var cl = new u16(++s);
  var cli = 0, cln = c[0], cls = 1;
  var w = function(v) {
    cl[cli++] = v;
  };
  for (var i = 1;i <= s; ++i) {
    if (c[i] == cln && i != s)
      ++cls;
    else {
      if (!cln && cls > 2) {
        for (;cls > 138; cls -= 138)
          w(32754);
        if (cls > 2) {
          w(cls > 10 ? cls - 11 << 5 | 28690 : cls - 3 << 5 | 12305);
          cls = 0;
        }
      } else if (cls > 3) {
        w(cln), --cls;
        for (;cls > 6; cls -= 6)
          w(8304);
        if (cls > 2)
          w(cls - 3 << 5 | 8208), cls = 0;
      }
      while (cls--)
        w(cln);
      cls = 1;
      cln = c[i];
    }
  }
  return { c: cl.subarray(0, cli), n: s };
};
var clen = function(cf, cl) {
  var l = 0;
  for (var i = 0;i < cl.length; ++i)
    l += cf[i] * cl[i];
  return l;
};
var wfblk = function(out, pos, dat) {
  var s = dat.length;
  var o = shft(pos + 2);
  out[o] = s & 255;
  out[o + 1] = s >> 8;
  out[o + 2] = out[o] ^ 255;
  out[o + 3] = out[o + 1] ^ 255;
  for (var i = 0;i < s; ++i)
    out[o + i + 4] = dat[i];
  return (o + 4 + s) * 8;
};
var wblk = function(dat, out, final, syms, lf, df, eb, li, bs, bl, p) {
  wbits(out, p++, final);
  ++lf[256];
  var _a = hTree(lf, 15), { t: dlt, l: mlb } = _a;
  var _b = hTree(df, 15), { t: ddt, l: mdb } = _b;
  var _c = lc(dlt), { c: lclt, n: nlc } = _c;
  var _d = lc(ddt), { c: lcdt, n: ndc } = _d;
  var lcfreq = new u16(19);
  for (var i = 0;i < lclt.length; ++i)
    ++lcfreq[lclt[i] & 31];
  for (var i = 0;i < lcdt.length; ++i)
    ++lcfreq[lcdt[i] & 31];
  var _e = hTree(lcfreq, 7), { t: lct, l: mlcb } = _e;
  var nlcc = 19;
  for (;nlcc > 4 && !lct[clim[nlcc - 1]]; --nlcc)
    ;
  var flen = bl + 5 << 3;
  var ftlen = clen(lf, flt) + clen(df, fdt) + eb;
  var dtlen = clen(lf, dlt) + clen(df, ddt) + eb + 14 + 3 * nlcc + clen(lcfreq, lct) + 2 * lcfreq[16] + 3 * lcfreq[17] + 7 * lcfreq[18];
  if (bs >= 0 && flen <= ftlen && flen <= dtlen)
    return wfblk(out, p, dat.subarray(bs, bs + bl));
  var lm, ll, dm, dl;
  wbits(out, p, 1 + (dtlen < ftlen)), p += 2;
  if (dtlen < ftlen) {
    lm = hMap(dlt, mlb, 0), ll = dlt, dm = hMap(ddt, mdb, 0), dl = ddt;
    var llm = hMap(lct, mlcb, 0);
    wbits(out, p, nlc - 257);
    wbits(out, p + 5, ndc - 1);
    wbits(out, p + 10, nlcc - 4);
    p += 14;
    for (var i = 0;i < nlcc; ++i)
      wbits(out, p + 3 * i, lct[clim[i]]);
    p += 3 * nlcc;
    var lcts = [lclt, lcdt];
    for (var it = 0;it < 2; ++it) {
      var clct = lcts[it];
      for (var i = 0;i < clct.length; ++i) {
        var len = clct[i] & 31;
        wbits(out, p, llm[len]), p += lct[len];
        if (len > 15)
          wbits(out, p, clct[i] >> 5 & 127), p += clct[i] >> 12;
      }
    }
  } else {
    lm = flm, ll = flt, dm = fdm, dl = fdt;
  }
  for (var i = 0;i < li; ++i) {
    var sym = syms[i];
    if (sym > 255) {
      var len = sym >> 18 & 31;
      wbits16(out, p, lm[len + 257]), p += ll[len + 257];
      if (len > 7)
        wbits(out, p, sym >> 23 & 31), p += fleb[len];
      var dst = sym & 31;
      wbits16(out, p, dm[dst]), p += dl[dst];
      if (dst > 3)
        wbits16(out, p, sym >> 5 & 8191), p += fdeb[dst];
    } else {
      wbits16(out, p, lm[sym]), p += ll[sym];
    }
  }
  wbits16(out, p, lm[256]);
  return p + ll[256];
};
var deo = /* @__PURE__ */ new i32([65540, 131080, 131088, 131104, 262176, 1048704, 1048832, 2114560, 2117632]);
var et = /* @__PURE__ */ new u8(0);
var dflt = function(dat, lvl, plvl, pre, post, st) {
  var s = st.z || dat.length;
  var o = new u8(pre + s + 5 * (1 + Math.ceil(s / 7000)) + post);
  var w = o.subarray(pre, o.length - post);
  var lst = st.l;
  var pos = (st.r || 0) & 7;
  if (lvl) {
    if (pos)
      w[0] = st.r >> 3;
    var opt = deo[lvl - 1];
    var n = opt >> 13, c = opt & 8191;
    var msk_1 = (1 << plvl) - 1;
    var prev = st.p || new u16(32768), head = st.h || new u16(msk_1 + 1);
    var bs1_1 = Math.ceil(plvl / 3), bs2_1 = 2 * bs1_1;
    var hsh = function(i) {
      return (dat[i] ^ dat[i + 1] << bs1_1 ^ dat[i + 2] << bs2_1) & msk_1;
    };
    var syms = new i32(25000);
    var lf = new u16(288), df = new u16(32);
    var lc_1 = 0, eb = 0, i = st.i || 0, li = 0, wi = st.w || 0, bs = 0;
    for (;i + 2 < s; ++i) {
      var hv = hsh(i);
      var imod = i & 32767, pimod = head[hv];
      prev[imod] = pimod;
      head[hv] = imod;
      if (wi <= i) {
        var rem = s - i;
        if ((lc_1 > 7000 || li > 24576) && (rem > 423 || !lst)) {
          pos = wblk(dat, w, 0, syms, lf, df, eb, li, bs, i - bs, pos);
          li = lc_1 = eb = 0, bs = i;
          for (var j = 0;j < 286; ++j)
            lf[j] = 0;
          for (var j = 0;j < 30; ++j)
            df[j] = 0;
        }
        var l = 2, d = 0, ch_1 = c, dif = imod - pimod & 32767;
        if (rem > 2 && hv == hsh(i - dif)) {
          var maxn = Math.min(n, rem) - 1;
          var maxd = Math.min(32767, i);
          var ml = Math.min(258, rem);
          while (dif <= maxd && --ch_1 && imod != pimod) {
            if (dat[i + l] == dat[i + l - dif]) {
              var nl = 0;
              for (;nl < ml && dat[i + nl] == dat[i + nl - dif]; ++nl)
                ;
              if (nl > l) {
                l = nl, d = dif;
                if (nl > maxn)
                  break;
                var mmd = Math.min(dif, nl - 2);
                var md = 0;
                for (var j = 0;j < mmd; ++j) {
                  var ti = i - dif + j & 32767;
                  var pti = prev[ti];
                  var cd = ti - pti & 32767;
                  if (cd > md)
                    md = cd, pimod = ti;
                }
              }
            }
            imod = pimod, pimod = prev[imod];
            dif += imod - pimod & 32767;
          }
        }
        if (d) {
          syms[li++] = 268435456 | revfl[l] << 18 | revfd[d];
          var lin = revfl[l] & 31, din = revfd[d] & 31;
          eb += fleb[lin] + fdeb[din];
          ++lf[257 + lin];
          ++df[din];
          wi = i + l;
          ++lc_1;
        } else {
          syms[li++] = dat[i];
          ++lf[dat[i]];
        }
      }
    }
    for (i = Math.max(i, wi);i < s; ++i) {
      syms[li++] = dat[i];
      ++lf[dat[i]];
    }
    pos = wblk(dat, w, lst, syms, lf, df, eb, li, bs, i - bs, pos);
    if (!lst) {
      st.r = pos & 7 | w[pos / 8 | 0] << 3;
      pos -= 7;
      st.h = head, st.p = prev, st.i = i, st.w = wi;
    }
  } else {
    for (var i = st.w || 0;i < s + lst; i += 65535) {
      var e = i + 65535;
      if (e >= s) {
        w[pos / 8 | 0] = lst;
        e = s;
      }
      pos = wfblk(w, pos + 1, dat.subarray(i, e));
    }
    st.i = s;
  }
  return slc(o, 0, pre + shft(pos) + post);
};
var crct = /* @__PURE__ */ function() {
  var t = new Int32Array(256);
  for (var i = 0;i < 256; ++i) {
    var c = i, k = 9;
    while (--k)
      c = (c & 1 && -306674912) ^ c >>> 1;
    t[i] = c;
  }
  return t;
}();
var crc = function() {
  var c = -1;
  return {
    p: function(d) {
      var cr = c;
      for (var i = 0;i < d.length; ++i)
        cr = crct[cr & 255 ^ d[i]] ^ cr >>> 8;
      c = cr;
    },
    d: function() {
      return ~c;
    }
  };
};
var dopt = function(dat, opt, pre, post, st) {
  if (!st) {
    st = { l: 1 };
    if (opt.dictionary) {
      var dict = opt.dictionary.subarray(-32768);
      var newDat = new u8(dict.length + dat.length);
      newDat.set(dict);
      newDat.set(dat, dict.length);
      dat = newDat;
      st.w = dict.length;
    }
  }
  return dflt(dat, opt.level == null ? 6 : opt.level, opt.mem == null ? st.l ? Math.ceil(Math.max(8, Math.min(13, Math.log(dat.length))) * 1.5) : 20 : 12 + opt.mem, pre, post, st);
};
var wbytes = function(d, b, v) {
  for (;v; ++b)
    d[b] = v, v >>>= 8;
};
var gzh = function(c, o) {
  var fn = o.filename;
  c[0] = 31, c[1] = 139, c[2] = 8, c[8] = o.level < 2 ? 4 : o.level == 9 ? 2 : 0, c[9] = 3;
  if (o.mtime != 0)
    wbytes(c, 4, Math.floor(new Date(o.mtime || Date.now()) / 1000));
  if (fn) {
    c[3] = 8;
    for (var i = 0;i <= fn.length; ++i)
      c[i + 10] = fn.charCodeAt(i);
  }
};
var gzs = function(d) {
  if (d[0] != 31 || d[1] != 139 || d[2] != 8)
    err(6, "invalid gzip data");
  var flg = d[3];
  var st = 10;
  if (flg & 4)
    st += (d[10] | d[11] << 8) + 2;
  for (var zs = (flg >> 3 & 1) + (flg >> 4 & 1);zs > 0; zs -= !d[st++])
    ;
  return st + (flg & 2);
};
var gzl = function(d) {
  var l = d.length;
  return (d[l - 4] | d[l - 3] << 8 | d[l - 2] << 16 | d[l - 1] << 24) >>> 0;
};
var gzhl = function(o) {
  return 10 + (o.filename ? o.filename.length + 1 : 0);
};
function gzipSync(data, opts) {
  if (!opts)
    opts = {};
  var c = crc(), l = data.length;
  c.p(data);
  var d = dopt(data, opts, gzhl(opts), 8), s = d.length;
  return gzh(d, opts), wbytes(d, s - 8, c.d()), wbytes(d, s - 4, l), d;
}
function gunzipSync(data, opts) {
  var st = gzs(data);
  if (st + 8 > data.length)
    err(6, "invalid gzip data");
  return inflt(data.subarray(st, -8), { i: 2 }, opts && opts.out || new u8(gzl(data)), opts && opts.dictionary);
}
var te = typeof TextEncoder != "undefined" && /* @__PURE__ */ new TextEncoder;
var td = typeof TextDecoder != "undefined" && /* @__PURE__ */ new TextDecoder;
var tds = 0;
try {
  td.decode(et, { stream: true });
  tds = 1;
} catch (e) {}
var dutf8 = function(d) {
  for (var r = "", i = 0;; ) {
    var c = d[i++];
    var eb = (c > 127) + (c > 223) + (c > 239);
    if (i + eb > d.length)
      return { s: r, r: slc(d, i - 1) };
    if (!eb)
      r += String.fromCharCode(c);
    else if (eb == 3) {
      c = ((c & 15) << 18 | (d[i++] & 63) << 12 | (d[i++] & 63) << 6 | d[i++] & 63) - 65536, r += String.fromCharCode(55296 | c >> 10, 56320 | c & 1023);
    } else if (eb & 1)
      r += String.fromCharCode((c & 31) << 6 | d[i++] & 63);
    else
      r += String.fromCharCode((c & 15) << 12 | (d[i++] & 63) << 6 | d[i++] & 63);
  }
};
function strToU8(str, latin1) {
  if (latin1) {
    var ar_1 = new u8(str.length);
    for (var i = 0;i < str.length; ++i)
      ar_1[i] = str.charCodeAt(i);
    return ar_1;
  }
  if (te)
    return te.encode(str);
  var l = str.length;
  var ar = new u8(str.length + (str.length >> 1));
  var ai = 0;
  var w = function(v) {
    ar[ai++] = v;
  };
  for (var i = 0;i < l; ++i) {
    if (ai + 5 > ar.length) {
      var n = new u8(ai + 8 + (l - i << 1));
      n.set(ar);
      ar = n;
    }
    var c = str.charCodeAt(i);
    if (c < 128 || latin1)
      w(c);
    else if (c < 2048)
      w(192 | c >> 6), w(128 | c & 63);
    else if (c > 55295 && c < 57344)
      c = 65536 + (c & 1023 << 10) | str.charCodeAt(++i) & 1023, w(240 | c >> 18), w(128 | c >> 12 & 63), w(128 | c >> 6 & 63), w(128 | c & 63);
    else
      w(224 | c >> 12), w(128 | c >> 6 & 63), w(128 | c & 63);
  }
  return slc(ar, 0, ai);
}
function strFromU8(dat, latin1) {
  if (latin1) {
    var r = "";
    for (var i = 0;i < dat.length; i += 16384)
      r += String.fromCharCode.apply(null, dat.subarray(i, i + 16384));
    return r;
  } else if (td) {
    return td.decode(dat);
  } else {
    var _a = dutf8(dat), { s, r } = _a;
    if (r.length)
      err(8);
    return s;
  }
}

// lib/no-ad-request.ts
var NO_AD_PLAYER_PARAMS = "oAEBogYBLg";
function noAdPlayerJson(endpoint, text) {
  const data = JSON.parse(text);
  const player = endpoint === "get_watch" ? data?.playerRequest : data;
  if (!player || typeof player !== "object" || Array.isArray(player))
    return null;
  player.params = NO_AD_PLAYER_PARAMS;
  return JSON.stringify(data);
}

// content/no-ad-request.ts
function noAdRequestBody(endpoint, body) {
  try {
    if (typeof body === "string")
      return noAdPlayerJson(endpoint, body);
    const bytes = body instanceof ArrayBuffer ? new Uint8Array(body) : ArrayBuffer.isView(body) ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength) : null;
    if (!bytes)
      return null;
    const gzipped = bytes[0] === 31 && bytes[1] === 139;
    const json = noAdPlayerJson(endpoint, strFromU8(gzipped ? gunzipSync(bytes) : bytes));
    return json === null ? null : gzipped ? gzipSync(strToU8(json)) : json;
  } catch {
    return null;
  }
}
async function noAdFetchArgs(args) {
  const [input, init] = args;
  const url = new URL(input instanceof Request ? input.url : input.toString(), location.href);
  if (!["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(url.hostname))
    return args;
  const endpoint = url.pathname.match(/^\/youtubei\/v1\/(player|get_watch)$/)?.[1];
  if (!endpoint)
    return args;
  try {
    const request = new Request(input instanceof Request ? input.clone() : url.href, init);
    if (request.method !== "POST")
      return args;
    const body = noAdRequestBody(endpoint, await request.clone().arrayBuffer());
    if (body !== null)
      return [new Request(request, { body })];
  } catch {}
  return args;
}

// content/intercept.ts
var adsBlocked = () => window.NouTube?.getSettings?.()?.blockAds !== false;
var playerOptions = () => ({
  showOriginalVideoTitle: Boolean(window.NouTube?.getSettings?.()?.showOriginalVideoTitle),
  blockAds: adsBlocked()
});
function defineInitial(name, get, set) {
  try {
    Object.defineProperty(window, name, { get, set, configurable: true });
  } catch {
    console.warn("NouScript: " + name + " is owned by the page");
  }
}
function intercept() {
  let initialData = window.ytInitialData;
  defineInitial("ytInitialData", () => initialData, (value) => {
    try {
      const blocklist = window.NouTube?.getBlocklist?.();
      filterListResponse(value, blocklist, { blockAds: adsBlocked(), hideShorts: window.NouTube?.shortsHidden });
    } catch (error) {
      console.error("NouScript initialData:", error);
    }
    initialData = value;
  });
  const filterInitialPlayerResponse = (value) => {
    try {
      if (value && typeof value === "object") {
        filterPlayerResponse(value, playerOptions());
      }
    } catch (error) {
      console.error("NouScript initialPlayerResponse:", error);
    }
    return value;
  };
  let initialPlayerResponse = filterInitialPlayerResponse(window.ytInitialPlayerResponse);
  defineInitial("ytInitialPlayerResponse", () => initialPlayerResponse, (value) => {
    initialPlayerResponse = filterInitialPlayerResponse(value);
  });
  let initialReelSequence = window.ytInitialReelWatchSequenceResponse;
  defineInitial("ytInitialReelWatchSequenceResponse", () => initialReelSequence, (value) => {
    try {
      const blocklist = window.NouTube?.getBlocklist?.();
      const options = { blockAds: adsBlocked() };
      if (typeof value === "string") {
        value = transformReelResponse(value, blocklist, options);
      } else {
        filterListResponse(value, blocklist, options);
      }
    } catch (error) {
      console.error("NouScript initialReelSequence:", error);
    }
    initialReelSequence = value;
  });
  const winFetch = fetch;
  window.fetch = async (...args) => {
    const request = args[0];
    const url = request instanceof Request ? request.url : request.toString();
    let res = await winFetch(...window.NouTubeNoAdRequests && adsBlocked() ? await noAdFetchArgs(args) : args);
    const match = new URL(url, location.origin).pathname.match(RE_INTERCEPT);
    const blocklist = window.NouTube?.getBlocklist?.();
    const settings = window.NouTube?.getSettings?.();
    const options = {
      showOriginalVideoTitle: Boolean(settings?.showOriginalVideoTitle),
      blockAds: settings?.blockAds !== false,
      hideShorts: window.NouTube?.shortsHidden
    };
    if (res.status > 200 || !match) {
      return res;
    }
    if (match[1] === "get_watch" && res.body) {
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      headers.delete("content-encoding");
      return new Response(transformWatchResponseStream(res.body, (text) => transformGetWatchResponse(text, options)), { status: res.status, statusText: res.statusText, headers });
    }
    const text = await res.text();
    const responseInit = {
      status: res.status,
      headers: res.headers
    };
    try {
      const fn = {
        browse: (text, blocklist) => transformBrowseResponse(text, blocklist, options),
        get_watch: (text) => transformGetWatchResponse(text, options),
        next: (text, blocklist) => transformBrowseResponse(text, blocklist, options),
        reel: (text, blocklist) => transformReelResponse(text, blocklist, options),
        search: (text, _blocklist) => transformSearchResponse(text, blocklist, options)
      }[match[1]] || ((text, blocklist) => transformPlayerResponse(text, blocklist, options));
      return new Response(fn(text, blocklist), responseInit);
    } catch (error) {
      console.error("NouScript:", error);
    }
    return new Response(text, responseInit);
  };
  const responseGetter = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "response").get;
  const textGetter = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, "responseText").get;
  const xhrOpen = XMLHttpRequest.prototype.open;
  const xhrSend = XMLHttpRequest.prototype.send;
  const playerEndpoints = new WeakMap;
  XMLHttpRequest.prototype.send = function(body) {
    const endpoint = playerEndpoints.get(this);
    const rewritten = window.NouTubeNoAdRequests && adsBlocked() && endpoint ? noAdRequestBody(endpoint, body) : null;
    return xhrSend.call(this, rewritten ?? body);
  };
  XMLHttpRequest.prototype.open = function(...args) {
    const url = args[1].toString();
    const parsed = new URL(url, location.origin);
    const endpoint = parsed.pathname.match(/^\/youtubei\/v1\/(player|get_watch)$/)?.[1];
    playerEndpoints.delete(this);
    if (args[0].toUpperCase() === "POST" && endpoint && ["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"].includes(parsed.hostname)) {
      playerEndpoints.set(this, endpoint);
    }
    const match = new URL(url, location.origin).pathname.match(RE_INTERCEPT);
    let cached = false;
    let filteredText;
    let filteredJson;
    const read = (asText) => {
      const original = () => (asText ? textGetter : responseGetter).call(this);
      if (!match || this.readyState !== 4 || this.status !== 200 || this.responseType !== "" && this.responseType !== "text" && this.responseType !== "json") {
        return original();
      }
      if (asText && this.responseType === "json")
        return original();
      if (cached)
        return this.responseType === "json" ? filteredJson : filteredText;
      const blocklist = window.NouTube?.getBlocklist?.();
      const settings = window.NouTube?.getSettings?.();
      const options = {
        showOriginalVideoTitle: Boolean(settings?.showOriginalVideoTitle),
        blockAds: settings?.blockAds !== false,
        hideShorts: window.NouTube?.shortsHidden
      };
      try {
        const fn = {
          browse: (text, blocklist) => transformBrowseResponse(text, blocklist, options),
          get_watch: (text) => transformGetWatchResponse(text, options),
          next: (text, blocklist) => transformBrowseResponse(text, blocklist, options),
          reel: (text, blocklist) => transformReelResponse(text, blocklist, options),
          search: (text, _blocklist) => transformSearchResponse(text, blocklist, options)
        }[match[1]] || ((text, blocklist) => transformPlayerResponse(text, blocklist, options));
        const text = this.responseType === "json" ? JSON.stringify(responseGetter.call(this)) : textGetter.call(this);
        filteredText = fn(text, blocklist);
        if (this.responseType === "json")
          filteredJson = JSON.parse(filteredText);
        cached = true;
        return this.responseType === "json" ? filteredJson : filteredText;
      } catch (error) {
        console.error("NouScript:", error);
        if (this.responseType === "json")
          filteredJson = responseGetter.call(this);
        else
          filteredText = textGetter.call(this);
        cached = true;
      }
      return this.responseType === "json" ? filteredJson : filteredText;
    };
    Object.defineProperties(this, {
      response: { configurable: true, get: () => read(false) },
      responseText: { configurable: true, get: () => read(true) }
    });
    return xhrOpen.apply(this, args);
  };
}

// content/ad-skip-fallback.ts
function skipVisibleAd(doc, enabled) {
  if (!enabled)
    return;
  const player = doc.querySelector(".ad-showing, .ad-interrupting");
  if (!player)
    return;
  const button = player.querySelector(".ytp-ad-skip-button-modern, .ytp-ad-skip-button, .ytp-skip-ad-button");
  if (button && !button.disabled && button.getClientRects().length > 0)
    button.click();
}
function installAdSkipFallback() {
  let scheduled = false;
  const check = () => {
    if (scheduled)
      return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      skipVisibleAd(document, window.NouTube?.getSettings?.()?.blockAds !== false);
    });
  };
  const observer = new MutationObserver(check);
  observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  check();
}

// ../PKTubeTV/adblock/tv-json.ts
function installTvJsonFilter(json = JSON) {
  const original = json.parse;
  json.parse = function(text, reviver) {
    const result = original.call(this, text, reviver);
    if (!result || typeof result !== "object" || Array.isArray(result))
      return result;
    try {
      if ("adPlacements" in result || "adSlots" in result || "playerAds" in result) {
        filterPlayerResponse(result, { blockAds: true });
      }
      if (result.contents?.tvBrowseRenderer || result.continuationContents) {
        filterListResponse(result, undefined, { blockAds: true });
      }
    } catch {}
    return result;
  };
}

// content/audio.ts
var l10nOriginal = {
  en: "original",
  es: "original",
  fr: "originale",
  de: "original",
  it: "originale",
  pt: "original",
  ru: "оригинал",
  ja: "オリジナル",
  ko: "원본",
  zh: "原始",
  ar: "أصلي",
  hi: "मूल",
  bn: "মূল",
  id: "asli",
  tr: "orijinal",
  vi: "nguyên bản",
  th: "ต้นฉบับ",
  nl: "origineel",
  pl: "oryginalny",
  sv: "original",
  fi: "alkuperäinen",
  no: "original",
  da: "original",
  cs: "originál",
  el: "πρωτότυπο",
  he: "מקורי",
  ro: "original",
  hu: "eredeti",
  uk: "оригінал",
  fa: "اصلی",
  ms: "asal",
  tl: "orihinal",
  ta: "அசல்",
  ur: "اصل",
  hr: "izvorni",
  bg: "оригинален",
  sk: "originál",
  sl: "izvirnik",
  sr: "оригинал",
  lt: "originalus",
  lv: "oriģināls",
  et: "originaal",
  ka: "ორიგინალი",
  az: "orijinal",
  uz: "asl",
  kk: "түпнұсқа",
  hy: "բնօրինակ",
  km: "ដើម",
  my: "မူရ်း",
  si: "මුල්",
  am: "የመጀመሪያው",
  ne: "मौलिक",
  lo: "ຕົ້ນສະບັບ",
  mn: "эх",
  bo: "དངོས་གཞི།",
  cy: "gwreiddiol",
  eo: "originala",
  eu: "jatorrizko",
  gl: "orixinal",
  gu: "મૂળ",
  ha: "asali",
  ig: "izugbe",
  is: "upprunalegt",
  jv: "asli",
  kn: "ಮೂಲ",
  ku: "orîjînal",
  ky: "түп нуска",
  lb: "original",
  mi: "taketake",
  ml: "യഥാർത്ഥ",
  mr: "मूळ",
  mt: "oriġinali",
  or: "ମୌଳିକ",
  pa: "ਅਸਲ",
  ps: "اصلي",
  sd: "اصل",
  sm: "muamua",
  sn: "chaicho",
  so: "asalka ah",
  sq: "origjinal",
  su: "asli",
  sw: "asili",
  te: "అసలు",
  tk: "asyl",
  tt: "оригиналь",
  ug: "ئەسلى",
  yi: "אריגינעל",
  yo: "atilẹba",
  zu: "okwangempela",
  af: "oorspronklik",
  bs: "originalni",
  ca: "original",
  ceb: "orihinal",
  co: "uriginale",
  fy: "oarspronklik",
  ga: "bunaidh",
  gd: "tùsail",
  haw: "kumu",
  hmn: "thawj",
  ht: "orijinal",
  ia: "original",
  ie: "original",
  io: "originala",
  kw: "gwredhek",
  la: "originalis",
  ln: "ya liboso",
  mg: "tany am-boalohany",
  mk: "оригинален",
  ny: "yoyamba",
  oc: "original",
  qu: "qallariy",
  rm: "original",
  rw: "cy'umwimerere",
  sa: "मूल",
  sc: "originale",
  st: "ea pele",
  tg: "аслӣ",
  to: "ʻuluaki",
  wo: "njëkk",
  xh: "yokuqala",
  "zh-tw": "原始"
};
var originalLabels = [...new Set(Object.values(l10nOriginal))];

// content/cast-audio.ts
function isLanguage(value) {
  return !!value && typeof value === "object" && (("getId" in value) && typeof value.getId === "function" || ("id" in value) && typeof value.id === "string");
}
function describe(track) {
  if (!track || typeof track !== "object")
    return;
  const info = "getLanguageInfo" in track && typeof track.getLanguageInfo === "function" ? track.getLanguageInfo() : Object.values(track).find((v) => isLanguage(v) && ("isDefault" in v)) ?? track;
  if (!isLanguage(info))
    return;
  const id = info.getId?.() ?? info.id;
  if (typeof id !== "string" || !/^[a-zA-Z]{2,3}(?:[-_][\w-]+)?(?:\.\d+)?$/.test(id) || id === "und")
    return;
  const name = String(info.getName?.() || info.name || info.displayName || id.split(".")[0]).slice(0, 100);
  const autoDubbed = Boolean(info.getIsAutoDubbed?.() ?? info.isAutoDubbed ?? (("isAutoDubbed" in track) && typeof track.isAutoDubbed === "function" && track.isAutoDubbed()));
  const lower = name.toLowerCase();
  const original = !autoDubbed && (id.endsWith(".4") || originalLabels.some((label) => lower.includes(label)));
  return { id, name, original, autoDubbed };
}
function readCastAudio(player, selectId) {
  try {
    if (!player || player.matches?.(".ad-showing, .ad-interrupting"))
      return;
    const tracks = [];
    const seen = new Set;
    let selected;
    const add = (track) => {
      const voice = describe(track);
      if (!voice || seen.has(voice.id) || tracks.length >= 80)
        return;
      seen.add(voice.id);
      tracks.push(voice);
      if (voice.id === selectId)
        selected = track;
    };
    for (const track of player.getAvailableAudioTracks?.() ?? [])
      add(track);
    if (selectId) {
      if (!selected || !player.setAudioTrack || player.setAudioTrack(selected) === false)
        return;
    }
    if (!tracks.length && !selectId) {
      for (const format of player.getPlayerResponse?.()?.streamingData?.adaptiveFormats ?? [])
        add(format.audioTrack);
    }
    const current = player.getAudioTrack?.();
    add(current);
    return { tracks, currentId: describe(current)?.id ?? "" };
  } catch {
    return;
  }
}

// content/cast-captions.ts
function label(value) {
  if (typeof value === "string")
    return value.trim();
  if (!value || typeof value !== "object")
    return "";
  if ("simpleText" in value && typeof value.simpleText === "string")
    return value.simpleText.trim();
  if ("runs" in value && Array.isArray(value.runs))
    return value.runs.map((run) => run?.text).join("").trim();
  return "";
}
function captionId(base, variant) {
  if (!variant)
    return base;
  if (base.length + variant.length < 80 && /^[\w.%+-]+$/.test(variant))
    return `${base}.${variant}`;
  let hash = 0;
  for (let i = 0;i < variant.length; i++)
    hash = Math.imul(31, hash) + variant.charCodeAt(i) | 0;
  return `${base}~${(hash >>> 0).toString(36)}`;
}
function describe2(value, response = false) {
  if (!value || typeof value !== "object")
    return;
  const track = value;
  const code = track.languageCode;
  if (typeof code !== "string" || !/^[a-z]{2,3}(?:[-_][a-z0-9]{1,8}){0,3}$/i.test(code))
    return;
  const vss = label(track.vssId ?? track.vss_id);
  const auto = track.kind === "asr" || vss.startsWith("a.");
  const base = (auto ? "a." : ".") + code;
  const suffix = vss.startsWith(`${base}.`) ? vss.slice(base.length + 1) : "";
  const language = label(track.languageName);
  const name = label(track.name);
  const menuName = !response && typeof track.name === "string" && name !== language && vss !== base ? name : "";
  const custom = label(track.trackName) || menuName || suffix;
  const display = label(track.displayName) || (response ? name : "") || (custom ? `${language || code} - ${custom}` : language || name || code);
  const id = captionId(base, suffix || custom);
  const result = { id, name: display.slice(0, 80), languageCode: code };
  if (auto)
    result.kind = "asr";
  if (custom)
    result.trackName = custom;
  if (language && language !== display)
    result.languageName = language.slice(0, 80);
  if (vss && vss !== id && vss.length <= 80 && /^[\w.%+-]+$/.test(vss))
    result.vssId = vss;
  return result;
}
function readCastCaptions(player, selectId) {
  try {
    if (!player || player.matches?.(".ad-showing, .ad-interrupting"))
      return;
    const tracks = [];
    const seen = new Set;
    let selection;
    const add = (values, response) => {
      if (!Array.isArray(values))
        return;
      for (const value of values) {
        if (tracks.length === 200)
          break;
        const track = describe2(value, response);
        if (!track || seen.has(track.id))
          continue;
        seen.add(track.id);
        if (track.id === selectId) {
          selection = { languageCode: track.languageCode, kind: track.kind ?? "", name: track.trackName ?? "" };
        }
        if (track.trackName)
          track.trackName = track.trackName.slice(0, 80);
        tracks.push(track);
      }
    };
    add(player.getOption?.("captions", "tracklist"), false);
    const hasMenu = tracks.length > 0;
    if (!hasMenu)
      add(player.getPlayerResponse?.()?.captions?.playerCaptionsTracklistRenderer?.captionTracks, true);
    if (selectId !== undefined) {
      if (!player.setOption || selectId !== "" && !selection)
        return;
      const modules = player.getOptions?.();
      if (modules ? !modules.includes("captions") : !hasMenu) {
        if (modules && !player.loadModule)
          return;
        if (player.loadModule?.("captions") === false)
          return;
      }
      if (player.setOption("captions", "track", selection ?? {}) === false)
        return;
    }
    const result = { tracks };
    const enabled = player.isSubtitlesOn?.();
    if (enabled === false)
      return { tracks, currentId: "" };
    const current = player.getOption?.("captions", "track");
    if (!current || typeof current !== "object" || Array.isArray(current))
      return result;
    if (!Object.keys(current).length)
      return enabled ? result : { tracks, currentId: "" };
    if ("translationLanguage" in current && current.translationLanguage)
      return result;
    const vss = "vss_id" in current ? current.vss_id : ("vssId" in current) ? current.vssId : undefined;
    if (typeof vss === "string" && seen.has(vss))
      return { tracks, currentId: vss };
    const active = describe2(current);
    if (!active)
      return result;
    if (!tracks.length)
      add([current], false);
    if (vss || "kind" in current || active.trackName) {
      if (seen.has(active.id))
        result.currentId = active.id;
    } else {
      const matches = tracks.filter((track) => track.languageCode === active.languageCode);
      if (matches.length === 1)
        result.currentId = matches[0].id;
    }
    return result;
  } catch {
    return;
  }
}

// ../PKTubeTV/adblock/remote-captions.ts
var mirror;
function presentCaptions(player, frame) {
  const source = frame && (player.querySelector("#ytp-caption-window-container, .ytp-caption-window-container") ?? player.querySelector(".caption-window, .captions-text"));
  if (mirror) {
    if (mirror.source === source && mirror.text.parentElement === frame)
      return;
    mirror.observer.disconnect();
    mirror.text.remove();
    mirror = undefined;
  }
  if (!frame || !source || frame.contains(source))
    return;
  const text = document.createElement("div");
  text.dir = "auto";
  text.hidden = true;
  text.style.cssText = `
    position:absolute; bottom:max(10.5%,env(safe-area-inset-bottom)); left:50%; transform:translateX(-50%); z-index:2;
    width:max-content; max-width:92%; pointer-events:none; padding:.1em .3em;
    font:500 4.5vmin/1.25 sans-serif; text-align:center; white-space:pre-line;
    overflow-wrap:anywhere; color:white; background:rgba(0,0,0,.8);`;
  const update = () => {
    const cue = source.getClientRects().length ? source.innerText.trim() : "";
    if (text.textContent === cue)
      return;
    text.textContent = cue;
    text.hidden = !cue;
  };
  const observer = new MutationObserver(update);
  observer.observe(source, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ["class", "style", "hidden"]
  });
  update();
  frame.appendChild(text);
  mirror = { source, text, observer };
}

// ../PKTubeTV/adblock/main.ts
Object.assign(window, {
  __pkCastAudio: readCastAudio,
  __pkCastCaptions: readCastCaptions,
  __pkPresentCaptions: presentCaptions
});
try {
  installTvJsonFilter();
  intercept();
} catch (error) {
  console.warn("PKTube TV: YouTube response filter unavailable", error);
}
function installSkip() {
  if (!document.documentElement)
    return;
  try {
    installAdSkipFallback();
  } catch (error) {
    console.warn("PKTube TV: skip fallback unavailable", error);
  }
}
if (document.documentElement)
  installSkip();
else
  document.addEventListener("DOMContentLoaded", installSkip, { once: true });
