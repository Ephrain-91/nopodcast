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

function findFirstChip(value) {
  if (!value || typeof value !== 'object') return null;
  if (value.chipCloudChipRenderer) return value.chipCloudChipRenderer;

  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findFirstChip(item);
      if (found) return found;
    }
    return null;
  }

  for (const child of Object.values(value)) {
    const found = findFirstChip(child);
    if (found) return found;
  }
  return null;
}

test('extrae los bloques de YTMUSIC_INITIAL_DATA del HTML', () => {
  assert.ok(initialData.length >= 2);
  assert.ok(initialData.some((entry) => entry.contents));
});

test('clasifica episodios y pistas de audio no musical', () => {
  assert.equal(Classifier.isNonMusicVideo(index, '7S2EqU5dl6b'), true);
  assert.equal(Classifier.isNonMusicVideo(index, 'IDiomWBE7H3'), true);
  assert.equal(Classifier.isNonMusicVideo(index, 'LAAuVBp7zSg'), true);
  assert.equal(Classifier.isNonMusicVideo(index, 'nI83FHTQw0j'), true);
  assert.equal(Classifier.isNonMusicVideo(index, 'iJjGXPqJvBG'), true);
  assert.equal(Classifier.isNonMusicVideo(index, 'bJBrez_ZJuH'), true);
  assert.equal(Classifier.isNonMusicVideo(index, '-zW6f-GSqKi'), true);
});

test('conserva canciones y videoclips musicales', () => {
  assert.equal(Classifier.isNonMusicVideo(index, 'Ls5hbU7gGIv'), false);
  assert.equal(index.allowedVideoIds.has('Ls5hbU7gGIv'), true);
  assert.equal(index.allowedVideoIds.has('ppHXpOfeABN'), true);
  assert.equal(Classifier.isNonMusicVideo(index, 'ppHXpOfeABN'), false);
});

test('clasifica programas de pódcast y conserva mixes', () => {
  assert.equal(
    Classifier.isNonMusicPlaylist(index, 'PLAwLA-bhKXHjYhWx8MPXw8q1Z1lFGK9Kb'),
    true
  );
  assert.equal(
    Classifier.isNonMusicPlaylist(index, 'PLENrmJe5Z0y3yZbCeYo05j2eZOHKlA0xt'),
    true
  );
  assert.equal(
    index.podcastShowIds.has('MPSPPLAwLA-bhKXHjYhWx8MPXw8q1Z1lFGK9Kb'),
    true
  );
  assert.equal(
    Classifier.isNonMusicPlaylist(index, 'RDYNaG1Fq1MWfE_A1JH73C'),
    false
  );
  assert.equal(Classifier.isNonMusicPlaylist(index, 'SE'), true);
});

test('clasifica enlaces del DOM', () => {
  assert.equal(
    Classifier.classifyHref(index, 'podcast/7S2EqU5dl6b').action,
    'hide'
  );
  assert.equal(
    Classifier.classifyHref(index, 'watch?v=7S2EqU5dl6b').action,
    'hide'
  );
  assert.equal(
    Classifier.classifyHref(index, 'watch?v=7S2EqU5dl6b&list=RDAMVM7S2EqU5dl6b')
      .action,
    'hide'
  );
  assert.equal(
    Classifier.classifyHref(index, 'watch?v=Ls5hbU7gGIv').action,
    'keep'
  );
  assert.equal(
    Classifier.classifyHref(
      index,
      'playlist?list=PLAwLA-bhKXHjYhWx8MPXw8q1Z1lFGK9Kb'
    ).action,
    'hide'
  );
  assert.notEqual(
    Classifier.classifyHref(index, 'playlist?list=RDYNaG1Fq1MWfE_A1JH73C').action,
    'hide'
  );
  assert.notEqual(
    Classifier.classifyHref(index, 'channel/UCPB2TRNxPlYmIBtPiHjjcd3').action,
    'hide'
  );
  assert.equal(
    Classifier.classifyHref(
      index,
      'https://music.youtube.com/podcast/7S2EqU5dl6b?si=abc'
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

  const fixtureChip = findFirstChip(initialData);
  assert.ok(fixtureChip);
  assert.equal(Classifier.isPodcastChipData(fixtureChip), true);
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
  assert.equal(ids.has('7S2EqU5dl6b'), true);
  assert.equal(
    ids.has('PLAwLA-bhKXHjYhWx8MPXw8q1Z1lFGK9Kb'),
    true
  );
  assert.equal(ids.has('Ls5hbU7gGIv'), false);
});
