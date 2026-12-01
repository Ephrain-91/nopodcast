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

test('reconoce el chip y la entrada de episodios para más tarde', () => {
  assert.equal(Classifier.isPodcastChipText('Pódcast'), true);
  assert.equal(Classifier.isPodcastChipText('Pódcasts'), true);
  assert.equal(Classifier.isPodcastChipText('Podcast'), true);
  assert.equal(Classifier.isPodcastChipText('Podcasts'), true);
  assert.equal(Classifier.isPodcastChipText('Podcast y música'), false);
  assert.equal(Classifier.isEpisodesForLaterText(index, 'Episodios para más tarde'), true);
  assert.equal(Classifier.isEpisodesForLaterText(index, 'Episodios para más tarde '), true);
  assert.equal(Classifier.isEpisodesForLaterText(index, 'Episodios guardados'), false);
});

test('reconoce la entrada de episodios por su endpoint en cualquier idioma', () => {
  const guide = {
    items: [
      {
        guideSectionRenderer: {
          items: [
            {
              guideEntryRenderer: {
                navigationEndpoint: { browseEndpoint: { browseId: 'VLSE' } },
                formattedTitle: { runs: [{ text: 'Escuchar más tarde' }] },
              },
            },
            {
              guideEntryRenderer: {
                entryData: { guideEntryData: { guideEntryId: 'SE' } },
                formattedTitle: { runs: [{ text: 'Escuchar después' }] },
              },
            },
            {
              guideEntryRenderer: {
                navigationEndpoint: {
                  browseEndpoint: { browseId: 'FEmusic_home' },
                },
                formattedTitle: { runs: [{ text: 'Inicio' }] },
              },
            },
          ],
        },
      },
    ],
  };

  const guideIndex = Classifier.buildIndex(guide);
  assert.equal(
    Classifier.isEpisodesForLaterText(guideIndex, 'Escuchar más tarde'),
    true
  );
  assert.equal(
    Classifier.isEpisodesForLaterText(guideIndex, 'Escuchar después'),
    true
  );
  assert.equal(Classifier.isEpisodesForLaterText(guideIndex, 'Inicio'), false);
  // El respaldo hardcodeado sigue funcionando si falta el dato de la guía.
  assert.equal(
    Classifier.isEpisodesForLaterText(guideIndex, 'Episodios para más tarde'),
    true
  );
});

test('no oculta por palabras en el título', () => {
  assert.equal(Classifier.isPodcastLabel('Podcast de música'), false);
  assert.equal(Classifier.isPodcastLabel('Entrevista con un artista'), false);
  assert.equal(Classifier.isEpisodeLabel('Episodio especial de mi canción'), false);
  assert.equal(Classifier.isEpisodeLabel('Episodio'), true);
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
