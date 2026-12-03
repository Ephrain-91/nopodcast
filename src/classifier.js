/*
 * NoPodcast classifier.
 *
 * This file is shared by the content script and the Node test suite. It has no
 * DOM dependencies: it only reads the JSON structures that YouTube Music puts
 * in YTMUSIC_INITIAL_DATA (and in its browse/next responses).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NoPodcastClassifier = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var PAGE_TYPE_PODCAST_SHOW = 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE';
  var PAGE_TYPE_NON_MUSIC_TRACK = 'MUSIC_PAGE_TYPE_NON_MUSIC_AUDIO_TRACK_PAGE';
  var VIDEO_TYPE_PODCAST_EPISODE = 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE';

  var COMPONENT_ATTR = 'data-nopodcast-component';
  var COMPONENT_PODCAST_CHIP = 'podcast-chip';
  var COMPONENT_EPISODES_FOR_LATER = 'episodes-for-later';

  var MUSIC_VIDEO_TYPES = new Set([
    'MUSIC_VIDEO_TYPE_OMV',
    'MUSIC_VIDEO_TYPE_UGC',
    'MUSIC_VIDEO_TYPE_ATV',
  ]);

  // "Episodios para más tarde" ("Episodes for later") is the auto-generated
  // playlist SE. It is not a music playlist even though its page type is
  // MUSIC_PAGE_TYPE_PLAYLIST.
  var KNOWN_NON_MUSIC_PLAYLIST_IDS = ['SE'];

  function createIndex() {
    return {
      // Video IDs (or MPED... browse IDs) that are non-music audio tracks.
      nonMusicTrackIds: new Set(),
      // Video IDs whose musicVideoType is MUSIC_VIDEO_TYPE_PODCAST_EPISODE.
      podcastEpisodeIds: new Set(),
      // Playlist IDs (or MPSP... browse IDs) of podcast shows.
      podcastShowIds: new Set(),
      // Explicitly preserved music videos.
      allowedVideoIds: new Set(),
      // Explicitly preserved playlists.
      allowedPlaylistIds: new Set(),
      // Known non-music playlists that do not carry a podcast page type.
      nonMusicPlaylistIds: new Set(KNOWN_NON_MUSIC_PLAYLIST_IDS),
    };
  }

  function addId(set, id) {
    if (typeof id === 'string' && id) set.add(id);
  }

  function addVideoVariant(set, id) {
    addId(set, id);
    if (id.indexOf('MPED') === 0) addId(set, id.slice(4));
    if (id.indexOf('podcast/') === 0) addId(set, id.slice(8));
  }

  function addPlaylistVariant(set, id) {
    addId(set, id);
    if (id.indexOf('MPSP') === 0) addId(set, id.slice(4));
    if (id.indexOf('VL') === 0) addId(set, id.slice(2));
    if (id.indexOf('podcast/') === 0) addId(set, id.slice(8));
  }

  function addNonMusicTrack(index, id) {
    addVideoVariant(index.nonMusicTrackIds, id);
  }

  function addPodcastEpisode(index, id) {
    addId(index.podcastEpisodeIds, id);
    addVideoVariant(index.nonMusicTrackIds, id);
  }

  function addPodcastShow(index, id) {
    addPlaylistVariant(index.podcastShowIds, id);
  }

  function addAllowedVideo(index, id) {
    addId(index.allowedVideoIds, id);
  }

  function getPageType(browseEndpoint) {
    return (
      browseEndpoint &&
      browseEndpoint.browseEndpointContextSupportedConfigs &&
      browseEndpoint.browseEndpointContextSupportedConfigs
        .browseEndpointContextMusicConfig &&
      browseEndpoint.browseEndpointContextSupportedConfigs
        .browseEndpointContextMusicConfig.pageType
    );
  }

  function processObject(value, index) {
    var browseEndpoint = value.browseEndpoint;
    if (browseEndpoint && typeof browseEndpoint === 'object') {
      var pageType = getPageType(browseEndpoint);
      var browseId = browseEndpoint.browseId;

      if (pageType === PAGE_TYPE_PODCAST_SHOW) {
        addPodcastShow(index, browseId);
      } else if (pageType === PAGE_TYPE_NON_MUSIC_TRACK) {
        addNonMusicTrack(index, browseId);
      }

      // Prefixes are stable even when the page type is missing.
      if (typeof browseId === 'string') {
        if (browseId.indexOf('MPSP') === 0) addPodcastShow(index, browseId);
        if (browseId.indexOf('MPED') === 0) addNonMusicTrack(index, browseId);
      }
    }

    var watchEndpoint = value.watchEndpoint;
    if (watchEndpoint && typeof watchEndpoint === 'object') {
      var videoType =
        watchEndpoint.watchEndpointMusicSupportedConfigs &&
        watchEndpoint.watchEndpointMusicSupportedConfigs
          .watchEndpointMusicConfig &&
        watchEndpoint.watchEndpointMusicSupportedConfigs
          .watchEndpointMusicConfig.musicVideoType;

      if (videoType === VIDEO_TYPE_PODCAST_EPISODE) {
        addPodcastEpisode(index, watchEndpoint.videoId);
      } else if (MUSIC_VIDEO_TYPES.has(videoType)) {
        addAllowedVideo(index, watchEndpoint.videoId);
      }
    }
  }

  function processString(value, index) {
    var match = value.match(/(?:^|\/)podcast\/([A-Za-z0-9_-]+)/);
    if (match) addPodcastEpisode(index, match[1]);
  }

  function mergeData(index, data, stats) {
    if (!index) index = createIndex();
    if (!data) return index;

    var stack = [data];
    var seen = new Set();

    while (stack.length) {
      var value = stack.pop();
      if (!value || typeof value !== 'object') continue;
      if (seen.has(value)) continue;
      seen.add(value);

      if (stats) stats.objects = (stats.objects || 0) + 1;

      if (Array.isArray(value)) {
        for (var i = 0; i < value.length; i += 1) stack.push(value[i]);
        continue;
      }

      processObject(value, index);

      // YTMUSIC_INITIAL_DATA entries look like
      // { path: '/browse', params: {...}, data: '{"contents":...}' }.
      // The data field is a JSON string in the page's ytcfg, while the
      // script-tag fallback already returns parsed objects.
      if (typeof value.data === 'string' && (value.path || value.params)) {
        try {
          stack.push(JSON.parse(value.data));
          if (stats) stats.jsonParsed = (stats.jsonParsed || 0) + 1;
        } catch (error) {
          // Not a JSON payload; ignore it.
        }
      }

      var keys = Object.keys(value);
      for (var k = 0; k < keys.length; k += 1) {
        var child = value[keys[k]];
        if (child && typeof child === 'object') {
          stack.push(child);
        } else if (typeof child === 'string') {
          if (stats) stats.strings = (stats.strings || 0) + 1;
          processString(child, index);
        }
      }
    }

    return index;
  }

  function buildIndex(data) {
    return mergeData(createIndex(), data);
  }

  function isNonMusicVideo(index, id) {
    if (!index || !id) return false;
    if (index.allowedVideoIds.has(id)) return false;
    return index.nonMusicTrackIds.has(id) || index.podcastEpisodeIds.has(id);
  }

  function isNonMusicPlaylist(index, id) {
    if (!index || !id) return false;
    if (index.allowedPlaylistIds.has(id)) return false;
    return index.podcastShowIds.has(id) || index.nonMusicPlaylistIds.has(id);
  }

  function classifyHref(index, href) {
    if (typeof href !== 'string' || !href) return { action: 'unknown' };

    var url;
    try {
      url = new URL(href, 'https://music.youtube.com/');
    } catch (error) {
      return { action: 'unknown' };
    }

    var path = url.pathname.replace(/^\/+/, '');
    var videoId = url.searchParams.get('v');
    var playlistId = url.searchParams.get('list');

    if (path.indexOf('podcast/') === 0) {
      var podcastId = path.slice('podcast/'.length).split('/')[0];
      return { action: 'hide', kind: 'episode', id: podcastId };
    }

    if (videoId) {
      if (isNonMusicVideo(index, videoId)) {
        return { action: 'hide', kind: 'video', id: videoId };
      }
      if (index && index.allowedVideoIds.has(videoId)) {
        return { action: 'keep', kind: 'video', id: videoId };
      }
    }

    if (playlistId) {
      if (isNonMusicPlaylist(index, playlistId)) {
        return { action: 'hide', kind: 'playlist', id: playlistId };
      }
      if (index && index.allowedPlaylistIds.has(playlistId)) {
        return { action: 'keep', kind: 'playlist', id: playlistId };
      }
    }

    if (path.indexOf('browse/') === 0) {
      var browseId = path.slice('browse/'.length).split('/')[0];
      if (isNonMusicVideo(index, browseId) || isNonMusicPlaylist(index, browseId)) {
        return { action: 'hide', kind: 'browse', id: browseId };
      }
      if (
        index &&
        (index.allowedVideoIds.has(browseId) || index.allowedPlaylistIds.has(browseId))
      ) {
        return { action: 'keep', kind: 'browse', id: browseId };
      }
    }

    return { action: 'unknown' };
  }

  // ---------------------------------------------------------------------------
  // Component metadata (read from the MAIN world by page.js)
  //
  // The podcast chip has no usable href or endpoint in the rendered DOM, and
  // every chip shares browseId "FEmusic_home". The JSON data does carry a
  // per-chip "params" value; the podcast filter contains the protobuf record
  // { field 1: 12, field 2: 3 } in both the current interface and the older
  // capture. That signature is used instead of the visible label, so the rule
  // works in any language and fails open when the structure is unknown.
  // ---------------------------------------------------------------------------

  var MAX_PARAMS_LENGTH = 4096;
  var MAX_PROTO_DEPTH = 4;
  var BASE64_CHARS =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

  function base64ToBytes(value) {
    if (typeof value !== 'string' || !value || value.length > MAX_PARAMS_LENGTH) {
      return null;
    }

    var match = /^([A-Za-z0-9+/]*)(={0,2})$/.exec(value);
    if (!match || !match[1] || match[1].length % 4 === 1) return null;

    var clean = match[1];
    var bytes = [];
    var buffer = 0;
    var bits = 0;

    for (var i = 0; i < clean.length; i += 1) {
      var index = BASE64_CHARS.indexOf(clean.charAt(i));
      if (index < 0) return null;
      buffer = (buffer << 6) | index;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((buffer >> bits) & 0xff);
      }
    }

    return bytes;
  }

  function readVarint(bytes, start) {
    var value = 0;
    var shift = 0;
    var position = start;
    var byte;

    while (position < bytes.length) {
      byte = bytes[position];
      position += 1;
      value += (byte & 0x7f) * Math.pow(2, shift);
      if ((byte & 0x80) === 0) return { value: value, next: position };
      shift += 7;
      if (shift > 35) return null;
    }

    return null;
  }

  function parseProtoFields(bytes) {
    if (!bytes || typeof bytes.length !== 'number') return null;

    var fields = [];
    var position = 0;

    while (position < bytes.length) {
      var tag = readVarint(bytes, position);
      if (!tag) return null;
      position = tag.next;

      var field = Math.floor(tag.value / 8);
      var wire = tag.value % 8;
      if (field <= 0) return null;

      if (wire === 0) {
        var scalar = readVarint(bytes, position);
        if (!scalar) return null;
        position = scalar.next;
        fields.push({ field: field, wire: wire, value: scalar.value });
      } else if (wire === 2) {
        var length = readVarint(bytes, position);
        if (!length) return null;
        position = length.next;
        var end = position + length.value;
        if (length.value < 0 || end > bytes.length) return null;
        fields.push({
          field: field,
          wire: wire,
          bytes: bytes.slice(position, end),
        });
        position = end;
      } else if (wire === 1) {
        if (position + 8 > bytes.length) return null;
        fields.push({ field: field, wire: wire });
        position += 8;
      } else if (wire === 5) {
        if (position + 4 > bytes.length) return null;
        fields.push({ field: field, wire: wire });
        position += 4;
      } else {
        return null;
      }
    }

    return fields;
  }

  function messageHasScalarPair(bytes, first, second) {
    var fields = parseProtoFields(bytes);
    if (!fields) return false;

    var hasFirst = false;
    var hasSecond = false;

    for (var i = 0; i < fields.length; i += 1) {
      var field = fields[i];
      if (field.wire !== 0) continue;
      if (field.field === 1 && field.value === first) hasFirst = true;
      if (field.field === 2 && field.value === second) hasSecond = true;
    }

    return hasFirst && hasSecond;
  }

  function findNestedScalarPair(bytes, depth, first, second) {
    if (depth > MAX_PROTO_DEPTH) return false;

    var fields = parseProtoFields(bytes);
    if (!fields) return false;

    for (var i = 0; i < fields.length; i += 1) {
      var field = fields[i];
      if (field.wire !== 2 || !field.bytes) continue;
      if (messageHasScalarPair(field.bytes, first, second)) return true;
      if (findNestedScalarPair(field.bytes, depth + 1, first, second)) {
        return true;
      }
    }

    return false;
  }

  function hasPodcastChipSignature(params) {
    var bytes = base64ToBytes(params);
    if (!bytes || bytes.length === 0) return false;
    return findNestedScalarPair(bytes, 0, 12, 3);
  }

  function unwrapRenderer(data, key) {
    if (!data || typeof data !== 'object') return null;
    if (data[key] && typeof data[key] === 'object') return data[key];
    return data;
  }

  function isPodcastChipData(data) {
    var chip = unwrapRenderer(data, 'chipCloudChipRenderer');
    if (!chip) return false;

    var browseEndpoint =
      chip.navigationEndpoint && chip.navigationEndpoint.browseEndpoint;
    if (!browseEndpoint || typeof browseEndpoint !== 'object') return false;

    if (browseEndpoint.browseId === 'FEmusic_podcasts') return true;
    if (browseEndpoint.browseId !== 'FEmusic_home') return false;

    return hasPodcastChipSignature(browseEndpoint.params);
  }

  function isEpisodesForLaterGuideData(data) {
    var guide = unwrapRenderer(data, 'guideEntryRenderer');
    if (!guide) return false;

    var browseEndpoint =
      guide.navigationEndpoint && guide.navigationEndpoint.browseEndpoint;
    var browseId = browseEndpoint && browseEndpoint.browseId;
    var guideEntryId =
      guide.entryData &&
      guide.entryData.guideEntryData &&
      guide.entryData.guideEntryData.guideEntryId;

    return browseId === 'VLSE' || browseId === 'SE' || guideEntryId === 'SE';
  }

  function decodeJsString(raw) {
    return raw.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|.)/g, function (match, escape) {
      if (escape.charAt(0) === 'x') {
        return String.fromCharCode(parseInt(escape.slice(1), 16));
      }
      if (escape.charAt(0) === 'u') {
        return String.fromCharCode(parseInt(escape.slice(1), 16));
      }
      switch (escape) {
        case 'n':
          return '\n';
        case 'r':
          return '\r';
        case 't':
          return '\t';
        case 'b':
          return '\b';
        case 'f':
          return '\f';
        case 'v':
          return '\v';
        case '0':
          return '\0';
        default:
          return escape;
      }
    });
  }

  function extractInitialDataFromScriptText(text) {
    if (typeof text !== 'string' || text.indexOf('initialData.push') === -1) {
      return [];
    }

    var result = [];
    var patterns = [
      /data:\s*'((?:[^'\\]|\\.)*)'/g,
      /data:\s*"((?:[^"\\]|\\.)*)"/g,
    ];

    for (var p = 0; p < patterns.length; p += 1) {
      var match;
      while ((match = patterns[p].exec(text)) !== null) {
        try {
          result.push(JSON.parse(decodeJsString(match[1])));
        } catch (error) {
          // Ignore a malformed block; the rest of the page can still work.
        }
      }
    }

    return result;
  }

  function extractInitialDataFromHtml(html) {
    return extractInitialDataFromScriptText(html);
  }

  function getEarlyCssIds(index) {
    var ids = new Set();
    var sets = [
      index.nonMusicTrackIds,
      index.podcastEpisodeIds,
      index.podcastShowIds,
      index.nonMusicPlaylistIds,
    ];

    for (var i = 0; i < sets.length; i += 1) {
      sets[i].forEach(function (id) {
        // Very short IDs (such as SE) would match too much in a CSS selector.
        if (id.length >= 6) ids.add(id);
      });
    }

    index.allowedVideoIds.forEach(function (id) {
      ids.delete(id);
    });
    index.allowedPlaylistIds.forEach(function (id) {
      ids.delete(id);
    });

    return ids;
  }

  return {
    createIndex: createIndex,
    mergeData: mergeData,
    buildIndex: buildIndex,
    isNonMusicVideo: isNonMusicVideo,
    isNonMusicPlaylist: isNonMusicPlaylist,
    classifyHref: classifyHref,
    hasPodcastChipSignature: hasPodcastChipSignature,
    isPodcastChipData: isPodcastChipData,
    isEpisodesForLaterGuideData: isEpisodesForLaterGuideData,
    extractInitialDataFromScriptText: extractInitialDataFromScriptText,
    extractInitialDataFromHtml: extractInitialDataFromHtml,
    getEarlyCssIds: getEarlyCssIds,
    constants: {
      PAGE_TYPE_PODCAST_SHOW: PAGE_TYPE_PODCAST_SHOW,
      PAGE_TYPE_NON_MUSIC_TRACK: PAGE_TYPE_NON_MUSIC_TRACK,
      VIDEO_TYPE_PODCAST_EPISODE: VIDEO_TYPE_PODCAST_EPISODE,
      MUSIC_VIDEO_TYPES: MUSIC_VIDEO_TYPES,
      COMPONENT_ATTR: COMPONENT_ATTR,
      COMPONENT_PODCAST_CHIP: COMPONENT_PODCAST_CHIP,
      COMPONENT_EPISODES_FOR_LATER: COMPONENT_EPISODES_FOR_LATER,
    },
  };
});
