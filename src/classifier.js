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

  var MUSIC_VIDEO_TYPES = new Set([
    'MUSIC_VIDEO_TYPE_OMV',
    'MUSIC_VIDEO_TYPE_UGC',
    'MUSIC_VIDEO_TYPE_ATV',
  ]);

  // "Episodios para más tarde" is the auto-generated playlist SE. It is not a
  // music playlist even though its page type is MUSIC_PAGE_TYPE_PLAYLIST.
  var KNOWN_NON_MUSIC_PLAYLIST_IDS = ['SE'];

  var PODCAST_LABELS = new Set([
    'podcast',
    'podcasts',
    'episodio',
    'episodios',
    'episode',
    'episodes',
  ]);

  var EPISODE_LABELS = new Set([
    'episodio',
    'episodios',
    'episode',
    'episodes',
  ]);

  var EPISODES_FOR_LATER_LABELS = new Set([
    'episodios para mas tarde',
    'episodios para ver mas tarde',
    'episodes for later',
    'episodes for watch later',
    'episodios para mais tarde',
  ]);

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
      // Localized titles of the "Episodes for later" guide entry, read from
      // the page data so the rule does not depend on hardcoded translations.
      episodesForLaterLabels: new Set(),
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

    // The guide entry links to the auto-generated playlist "SE" (browseId
    // "VLSE"). Its title is localized, so take it from the page data instead
    // of hardcoding every translation.
    var guideEntry = value.guideEntryRenderer;
    if (guideEntry && guideEntry.formattedTitle && guideEntry.formattedTitle.runs) {
      var guideEndpoint =
        guideEntry.navigationEndpoint && guideEntry.navigationEndpoint.browseEndpoint;
      var guideBrowseId = guideEndpoint && guideEndpoint.browseId;
      var guideEntryId =
        guideEntry.entryData &&
        guideEntry.entryData.guideEntryData &&
        guideEntry.entryData.guideEntryData.guideEntryId;

      if (guideEntryId === 'SE' || guideBrowseId === 'VLSE' || guideBrowseId === 'SE') {
        addId(
          index.episodesForLaterLabels,
          normalizeText(
            guideEntry.formattedTitle.runs
              .map(function (run) {
                return run.text;
              })
              .join('')
          )
        );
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

  function mergeData(index, data) {
    if (!index) index = createIndex();
    if (!data) return index;

    var stack = [data];
    var seen = new Set();

    while (stack.length) {
      var value = stack.pop();
      if (!value || typeof value !== 'object') continue;
      if (seen.has(value)) continue;
      seen.add(value);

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

  function normalizeText(text) {
    return String(text == null ? '' : text)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isPodcastLabel(text) {
    var normalized = normalizeText(text);
    if (!normalized) return false;
    if (PODCAST_LABELS.has(normalized)) return true;

    // "Pódcast • 1 M de visualizaciones" and similar subtitles.
    var firstPart = normalized.split(' • ')[0].trim();
    return PODCAST_LABELS.has(firstPart);
  }

  function isEpisodeLabel(text) {
    var normalized = normalizeText(text);
    if (!normalized) return false;
    var firstPart = normalized.split(' • ')[0].trim();
    return EPISODE_LABELS.has(firstPart);
  }

  // The podcast chip has no stable endpoint in the DOM: every chip uses
  // FEmusic_home and the chip's <a> carries no href or params. This visible
  // label is the only signal. It is deliberately exact and fails open: a
  // translated label leaves the chip visible instead of hiding a music chip.
  function isPodcastChipText(text) {
    var normalized = normalizeText(text);
    return normalized === 'podcast' || normalized === 'podcasts';
  }

  function isEpisodesForLaterText(index, text) {
    var normalized = normalizeText(text);
    if (
      index &&
      index.episodesForLaterLabels &&
      index.episodesForLaterLabels.has(normalized)
    ) {
      return true;
    }
    return EPISODES_FOR_LATER_LABELS.has(normalized);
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
    normalizeText: normalizeText,
    isPodcastLabel: isPodcastLabel,
    isEpisodeLabel: isEpisodeLabel,
    isPodcastChipText: isPodcastChipText,
    isEpisodesForLaterText: isEpisodesForLaterText,
    extractInitialDataFromScriptText: extractInitialDataFromScriptText,
    extractInitialDataFromHtml: extractInitialDataFromHtml,
    getEarlyCssIds: getEarlyCssIds,
    constants: {
      PAGE_TYPE_PODCAST_SHOW: PAGE_TYPE_PODCAST_SHOW,
      PAGE_TYPE_NON_MUSIC_TRACK: PAGE_TYPE_NON_MUSIC_TRACK,
      VIDEO_TYPE_PODCAST_EPISODE: VIDEO_TYPE_PODCAST_EPISODE,
      MUSIC_VIDEO_TYPES: MUSIC_VIDEO_TYPES,
    },
  };
});
