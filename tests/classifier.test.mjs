import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Classifier = require('../src/classifier.js');

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const html = readFileSync(
  join(root, 'tests', 'fixtures', 'ytmusic-home.html'),
  'utf8'
);
const initialData = Classifier.extractInitialDataFromHtml(html);
const index = Classifier.buildIndex(initialData);

// Chip params captured from music.youtube.com in Spanish, French and English
// (identical in all three) plus the older value stored in the fixture.
const PODCAST_CHIP_PARAMS_CURRENT =
  'ggNCSgQIDBADSgQIBxABSgQIBRABSgQIChABSgQIDRABSgQICRABSgQICBABSgQIDhABSgQIBBABSgQIAxABSgQIBhAB';
const PODCAST_CHIP_PARAMS_LEGACY =
  'ggNCSgQIDBADSgQICRABSgQICBABSgQIBxABSgQIBBABSgQIDhABSgQIAxABSgQIDRABSgQIChABSgQIBhABSgQIBRAB';
const RELAX_CHIP_PARAMS =
  'ggNCSgQIDBABSgQIBxADSgQIBRABSgQIChABSgQIDRABSgQICRABSgQICBABSgQIDhABSgQIBBABSgQIAxABSgQIBhAB';
const FOCUS_CHIP_PARAMS =
  'ggNCSgQIDBABSgQIBxABSgQIBRABSgQIChABSgQIDRABSgQICRABSgQICBABSgQIDhABSgQIBBABSgQIAxABSgQIBhAD';

function chipData({ text = '', browseId = 'FEmusic_home', params } = {}) {
  return {
    chipCloudChipRenderer: {
      text: text ? { runs: [{ text }] } : undefined,
      navigationEndpoint: {
        browseEndpoint: { browseId, params },
      },
    },
  };
}

function guideData(browseId, guideEntryId) {
  return {
    guideEntryRenderer: {
      navigationEndpoint: { browseEndpoint: { browseId } },
      entryData: { guideEntryData: { guideEntryId } },
    },
  };
}

function findChips(value, out = []) {
  if (!value || typeof value !== 'object') return out;
  if (value.chipCloudChipRenderer) {
    out.push(value.chipCloudChipRenderer);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) findChips(item, out);
    return out;
  }
  for (const child of Object.values(value)) findChips(child, out);
  return out;
}

// Derives the IDs that the fixture should hide or keep from its own metadata
// (page type, music video type and browseId prefixes), with a traversal that is
// independent from the classifier. The tests assert the rule instead of the
// synthetic IDs produced by the sanitizer, so regenerating the fixture from a
// new capture no longer breaks them.
function addBrowseVariants(set, id) {
  if (typeof id !== 'string' || !id) return;
  const value =
    id.startsWith('MPED') || id.startsWith('MPSP') ? id.slice(4) : id;
  if (value) set.add(value);
}

function scanExpectations(
  value,
  acc = {
    hiddenVideos: new Set(),
    keptVideos: new Set(),
    hiddenPlaylists: new Set(),
    mixes: new Set(),
    channels: new Set(),
  }
) {
  if (!value || typeof value !== 'object') return acc;

  if (Array.isArray(value)) {
    for (const child of value) scanExpectations(child, acc);
    return acc;
  }

  const browseEndpoint = value.browseEndpoint;
  if (browseEndpoint && typeof browseEndpoint === 'object') {
    const config =
      browseEndpoint.browseEndpointContextSupportedConfigs &&
      browseEndpoint.browseEndpointContextSupportedConfigs
        .browseEndpointContextMusicConfig;
    const pageType = config && config.pageType;
    const browseId = browseEndpoint.browseId;

    if (pageType === 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE') {
      addBrowseVariants(acc.hiddenPlaylists, browseId);
    }
    if (pageType === 'MUSIC_PAGE_TYPE_NON_MUSIC_AUDIO_TRACK_PAGE') {
      addBrowseVariants(acc.hiddenVideos, browseId);
    }
    if (typeof browseId === 'string') {
      if (browseId.startsWith('MPSP')) {
        addBrowseVariants(acc.hiddenPlaylists, browseId);
      }
      if (browseId.startsWith('MPED')) {
        addBrowseVariants(acc.hiddenVideos, browseId);
      }
      if (browseId.startsWith('UC') && browseId.length === 24) {
        acc.channels.add(browseId);
      }
    }
  }

  const watchEndpoint = value.watchEndpoint;
  if (watchEndpoint && typeof watchEndpoint === 'object') {
    const config =
      watchEndpoint.watchEndpointMusicSupportedConfigs &&
      watchEndpoint.watchEndpointMusicSupportedConfigs.watchEndpointMusicConfig;
    const videoType = config && config.musicVideoType;
    const videoId = watchEndpoint.videoId;

    if (videoType === 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE') {
      addBrowseVariants(acc.hiddenVideos, videoId);
    } else if (
      videoType === 'MUSIC_VIDEO_TYPE_OMV' ||
      videoType === 'MUSIC_VIDEO_TYPE_UGC' ||
      videoType === 'MUSIC_VIDEO_TYPE_ATV'
    ) {
      if (videoId) acc.keptVideos.add(videoId);
    }
  }

  if (typeof value.playlistId === 'string' && value.playlistId.startsWith('RD')) {
    acc.mixes.add(value.playlistId);
  }

  for (const child of Object.values(value)) scanExpectations(child, acc);
  return acc;
}

const expected = scanExpectations(initialData);
const hiddenVideoIds = [...expected.hiddenVideos].filter(
  (id) => !expected.keptVideos.has(id)
);

// Replaces the visible text with a sentinel while keeping the structure, to
// prove that the classifier never reads titles or labels.
function scrambleVisibleText(value) {
  if (Array.isArray(value)) return value.map(scrambleVisibleText);
  if (!value || typeof value !== 'object') return value;
  const out = {};
  for (const key of Object.keys(value)) {
    if ((key === 'text' || key === 'label') && typeof value[key] === 'string') {
      out[key] = 'texto irrelevante';
    } else {
      out[key] = scrambleVisibleText(value[key]);
    }
  }
  return out;
}

test('extrae los bloques de YTMUSIC_INITIAL_DATA del HTML', () => {
  assert.ok(initialData.length >= 2);
  assert.ok(initialData.some((entry) => entry.contents));
});

test('clasifica episodios y pistas de audio no musical', () => {
  assert.ok(hiddenVideoIds.length > 0);
  for (const id of hiddenVideoIds) {
    assert.equal(Classifier.isNonMusicVideo(index, id), true, id);
  }
});

test('conserva canciones y videoclips musicales', () => {
  assert.ok(expected.keptVideos.size > 0);
  for (const id of expected.keptVideos) {
    assert.equal(index.allowedVideoIds.has(id), true, id);
    assert.equal(Classifier.isNonMusicVideo(index, id), false, id);
  }
});

test('clasifica programas de pódcast y conserva mixes', () => {
  assert.ok(expected.hiddenPlaylists.size > 0);
  for (const id of expected.hiddenPlaylists) {
    assert.equal(Classifier.isNonMusicPlaylist(index, id), true, id);
  }
  assert.equal(Classifier.isNonMusicPlaylist(index, 'SE'), true);

  assert.ok(expected.mixes.size > 0);
  for (const id of expected.mixes) {
    assert.equal(Classifier.isNonMusicPlaylist(index, id), false, id);
  }
});

test('clasifica enlaces del DOM', () => {
  const episodeId = hiddenVideoIds[0];
  const songId = [...expected.keptVideos][0];
  const showId = [...expected.hiddenPlaylists][0];
  const mixId = [...expected.mixes][0];
  const channelId = [...expected.channels][0];

  assert.ok(episodeId && songId && showId && mixId && channelId);

  assert.equal(
    Classifier.classifyHref(index, `podcast/${episodeId}`).action,
    'hide'
  );
  assert.equal(
    Classifier.classifyHref(index, `watch?v=${episodeId}`).action,
    'hide'
  );
  assert.equal(
    Classifier.classifyHref(index, `watch?v=${episodeId}&list=RDAMVM${episodeId}`)
      .action,
    'hide'
  );
  assert.equal(
    Classifier.classifyHref(index, `watch?v=${songId}`).action,
    'keep'
  );
  assert.equal(
    Classifier.classifyHref(index, `playlist?list=${showId}`).action,
    'hide'
  );
  assert.notEqual(
    Classifier.classifyHref(index, `playlist?list=${mixId}`).action,
    'hide'
  );
  assert.notEqual(
    Classifier.classifyHref(index, `channel/${channelId}`).action,
    'hide'
  );
  assert.equal(
    Classifier.classifyHref(
      index,
      `https://music.youtube.com/podcast/${episodeId}?si=abc`
    ).action,
    'hide'
  );
});

test('reconoce el chip de pódcasts por su firma y no por la etiqueta', () => {
  for (const params of [
    PODCAST_CHIP_PARAMS_CURRENT,
    PODCAST_CHIP_PARAMS_LEGACY,
  ]) {
    assert.equal(Classifier.isPodcastChipData(chipData({ text: 'Podcasts', params })), true);
    assert.equal(Classifier.isPodcastChipData(chipData({ text: 'Pódcasts', params })), true);
    assert.equal(
      Classifier.isPodcastChipData(chipData({ text: 'etiqueta arbitraria', params })),
      true
    );
  }

  assert.equal(Classifier.hasPodcastChipSignature(PODCAST_CHIP_PARAMS_CURRENT), true);
  assert.equal(Classifier.hasPodcastChipSignature(PODCAST_CHIP_PARAMS_LEGACY), true);

  assert.equal(
    Classifier.isPodcastChipData(chipData({ text: 'Podcasts', params: RELAX_CHIP_PARAMS })),
    false
  );
  assert.equal(
    Classifier.isPodcastChipData(chipData({ text: 'Relax', params: RELAX_CHIP_PARAMS })),
    false
  );
  assert.equal(
    Classifier.isPodcastChipData(chipData({ text: 'Focus', params: FOCUS_CHIP_PARAMS })),
    false
  );

  assert.equal(
    Classifier.isPodcastChipData({
      chipCloudChipRenderer: {
        navigationEndpoint: { browseEndpoint: { browseId: 'FEmusic_podcasts' } },
      },
    }),
    true
  );
  assert.equal(
    Classifier.isPodcastChipData(chipData({ browseId: 'FEmusic_explore' })),
    false
  );
  assert.equal(Classifier.isPodcastChipData(null), false);
  assert.equal(Classifier.isPodcastChipData({}), false);

  const fixtureChips = findChips(initialData);
  assert.ok(fixtureChips.length > 0);
  assert.ok(fixtureChips.some((chip) => Classifier.isPodcastChipData(chip)));
});

test('falla de forma segura con params de chip inválidos', () => {
  const invalidParams = [
    null,
    undefined,
    '',
    'no-base64',
    'ggNC===',
    'A'.repeat(5000),
    Buffer.from([0x08, 0x80]).toString('base64'),
    Buffer.from([0x0b]).toString('base64'),
    Buffer.from([0x82, 0x03]).toString('base64'),
  ];

  for (const params of invalidParams) {
    assert.equal(Classifier.isPodcastChipData(chipData({ params })), false);
  }

  assert.equal(Classifier.hasPodcastChipSignature(null), false);
  assert.equal(Classifier.hasPodcastChipSignature('%%%'), false);
});

test('reconoce la entrada de episodios por VLSE/SE y no por su título', () => {
  assert.equal(Classifier.isEpisodesForLaterGuideData(guideData('VLSE')), true);
  assert.equal(Classifier.isEpisodesForLaterGuideData(guideData('SE')), true);
  assert.equal(
    Classifier.isEpisodesForLaterGuideData(guideData(undefined, 'SE')),
    true
  );

  assert.equal(Classifier.isEpisodesForLaterGuideData(guideData('VLLM')), false);
  assert.equal(Classifier.isEpisodesForLaterGuideData(guideData('VLSS')), false);
  assert.equal(
    Classifier.isEpisodesForLaterGuideData(guideData('VLPLdesconocida')),
    false
  );
  assert.equal(
    Classifier.isEpisodesForLaterGuideData({
      guideEntryRenderer: {
        formattedTitle: { runs: [{ text: 'Episodes for Later' }] },
      },
    }),
    false
  );
  assert.equal(Classifier.isEpisodesForLaterGuideData(null), false);
});

test('ya no expone reglas de clasificación por texto visible', () => {
  assert.equal(Classifier.isPodcastLabel, undefined);
  assert.equal(Classifier.isEpisodeLabel, undefined);
  assert.equal(Classifier.isPodcastChipText, undefined);
  assert.equal(Classifier.isEpisodesForLaterText, undefined);
  assert.equal(Classifier.normalizeText, undefined);
  assert.equal(Classifier.createIndex().episodesForLaterLabels, undefined);
  assert.equal(
    Classifier.constants.COMPONENT_ATTR,
    'data-nopodcast-component'
  );
  assert.equal(Classifier.constants.COMPONENT_PODCAST_CHIP, 'podcast-chip');
  assert.equal(
    Classifier.constants.COMPONENT_EPISODES_FOR_LATER,
    'episodes-for-later'
  );
});

test('una tarjeta sin metadatos permanece desconocida aunque su texto mencione pódcast', () => {
  assert.equal(
    Classifier.classifyHref(index, 'playlist?list=PLdesconocida123456').action,
    'unknown'
  );
  assert.equal(
    Classifier.classifyHref(index, 'watch?v=desconocido123').action,
    'unknown'
  );
});

test('oculta programas por metadatos y no por el título de la estantería', () => {
  const shelf = {
    contents: {
      musicCarouselShelfRenderer: {
        header: {
          musicCarouselShelfBasicHeaderRenderer: {
            title: { runs: [{ text: 'Programas para ti' }] },
          },
        },
        contents: [
          {
            musicTwoRowItemRenderer: {
              navigationEndpoint: {
                browseEndpoint: {
                  browseId: 'MPSPPLprogramaUno123456',
                  browseEndpointContextSupportedConfigs: {
                    browseEndpointContextMusicConfig: {
                      pageType: 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE',
                    },
                  },
                },
              },
            },
          },
          {
            musicTwoRowItemRenderer: {
              navigationEndpoint: {
                browseEndpoint: {
                  browseId: 'MPSPPLprogramaDos123456',
                  browseEndpointContextSupportedConfigs: {
                    browseEndpointContextMusicConfig: {
                      pageType: 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE',
                    },
                  },
                },
              },
            },
          },
          {
            musicTwoRowItemRenderer: {
              navigationEndpoint: {
                browseEndpoint: {
                  browseId: 'MPREalbumMusical123456',
                  browseEndpointContextSupportedConfigs: {
                    browseEndpointContextMusicConfig: {
                      pageType: 'MUSIC_PAGE_TYPE_ALBUM',
                    },
                  },
                },
              },
            },
          },
        ],
      },
    },
  };

  const shelfIndex = Classifier.buildIndex(shelf);
  assert.equal(
    Classifier.isNonMusicPlaylist(shelfIndex, 'PLprogramaUno123456'),
    true
  );
  assert.equal(
    Classifier.isNonMusicPlaylist(shelfIndex, 'PLprogramaDos123456'),
    true
  );
  assert.equal(
    Classifier.classifyHref(
      shelfIndex,
      'playlist?list=PLprogramaUno123456'
    ).action,
    'hide'
  );
  assert.notEqual(
    Classifier.classifyHref(shelfIndex, 'browse/MPREalbumMusical123456').action,
    'hide'
  );
  assert.equal(Classifier.isNonMusicShelfTitle, undefined);
});

test('fusiona datos dinámicos nuevos', () => {
  const dynamic = {
    contents: {
      musicCarouselShelfRenderer: {
        contents: [
          {
            musicTwoRowItemRenderer: {
              navigationEndpoint: {
                browseEndpoint: {
                  browseId: 'MPSPPLnuevoPrograma123',
                  browseEndpointContextSupportedConfigs: {
                    browseEndpointContextMusicConfig: {
                      pageType: 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE',
                    },
                  },
                },
              },
            },
          },
          {
            musicTwoRowItemRenderer: {
              navigationEndpoint: {
                watchEndpoint: {
                  videoId: 'nuevoEpisodio123',
                  watchEndpointMusicSupportedConfigs: {
                    watchEndpointMusicConfig: {
                      musicVideoType: 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE',
                    },
                  },
                },
              },
            },
          },
        ],
      },
    },
  };

  const dynamicIndex = Classifier.buildIndex(dynamic);
  assert.equal(Classifier.isNonMusicPlaylist(dynamicIndex, 'PLnuevoPrograma123'), true);
  assert.equal(Classifier.isNonMusicVideo(dynamicIndex, 'nuevoEpisodio123'), true);
});

test('acepta YTMUSIC_INITIAL_DATA con el campo data como texto JSON', () => {
  const raw = [
    {
      path: '/browse',
      params: {},
      data: JSON.stringify({
        contents: {
          musicTwoRowItemRenderer: {
            navigationEndpoint: {
              browseEndpoint: {
                browseId: 'MPSPPLtextoJson123456',
                browseEndpointContextSupportedConfigs: {
                  browseEndpointContextMusicConfig: {
                    pageType: 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE',
                  },
                },
              },
            },
          },
        },
      }),
    },
  ];

  const rawIndex = Classifier.buildIndex(raw);
  assert.equal(Classifier.isNonMusicPlaylist(rawIndex, 'PLtextoJson123456'), true);
});

test('decodifica los escapes de JavaScript del script inicial', () => {
  const sample = String.raw`initialData.push({path: '/x', data: '{\x22a\x22:\x22b\x22}'});`;
  assert.deepEqual(Classifier.extractInitialDataFromScriptText(sample), [
    { a: 'b' },
  ]);

  const doubleQuoted = String.raw`initialData.push({path: '/x', data: "{\"a\":\"b\"}"});`;
  assert.deepEqual(Classifier.extractInitialDataFromScriptText(doubleQuoted), [
    { a: 'b' },
  ]);
});

test('las reglas CSS tempranas no usan IDs demasiado cortos', () => {
  const ids = Classifier.getEarlyCssIds(index);
  assert.equal(ids.has('SE'), false);
  assert.ok(hiddenVideoIds.some((id) => ids.has(id)));
  for (const id of ids) {
    assert.ok(id.length >= 6, id);
  }
  for (const id of index.allowedVideoIds) assert.equal(ids.has(id), false);
  for (const id of index.allowedPlaylistIds) assert.equal(ids.has(id), false);
});

test('la clasificación no cambia si se altera el texto visible', () => {
  const scrambled = Classifier.buildIndex(scrambleVisibleText(initialData));
  const sorted = (set) => [...set].sort();

  assert.deepEqual(sorted(scrambled.nonMusicTrackIds), sorted(index.nonMusicTrackIds));
  assert.deepEqual(sorted(scrambled.podcastEpisodeIds), sorted(index.podcastEpisodeIds));
  assert.deepEqual(sorted(scrambled.podcastShowIds), sorted(index.podcastShowIds));
  assert.deepEqual(sorted(scrambled.allowedVideoIds), sorted(index.allowedVideoIds));
  assert.deepEqual(
    sorted(scrambled.allowedPlaylistIds),
    sorted(index.allowedPlaylistIds)
  );
});

test('mergeData puede devolver estadísticas de recorrido', () => {
  const stats = { objects: 0, strings: 0, jsonParsed: 0 };
  const data = [
    { path: '/browse', data: JSON.stringify({ title: 'podcast/abc123' }) },
    { watchEndpoint: { videoId: 'abc123' } },
  ];

  Classifier.mergeData(Classifier.createIndex(), data, stats);

  assert.ok(stats.objects > 0);
  assert.ok(stats.strings > 0);
  assert.equal(stats.jsonParsed, 1);
});
