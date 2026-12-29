import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import fs from 'node:fs';

const hookSource = fs.readFileSync(new URL('./ytadblock_hook.js', import.meta.url), 'utf8');
const bundleSource = fs.readFileSync(
  new URL('../tvprobe/up/a3_js_07a4c24d3c7bbe00_0.js', import.meta.url),
  'utf8'
);
const watchNextRaw = fs.readFileSync(
  new URL('../tvprobe/ytadblock/yt_next_dQw4w9WgXcQ.json', import.meta.url),
  'utf8'
);

function makeContext(initial) {
  const ctx = { console, setTimeout, clearTimeout, Promise };
  ctx.window = ctx;
  if (initial) {
    for (const [k, v] of Object.entries(initial)) ctx[k] = v;
  }
  vm.createContext(ctx);
  vm.runInContext(hookSource, ctx, { filename: 'ytadblock_hook.js' });
  return ctx;
}

function nativeClone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('hook installs idempotently and does not double-wrap JSON.parse', () => {
  const ctx = makeContext();
  const first = vm.runInContext('JSON.parse', ctx);
  vm.runInContext(hookSource, ctx);
  const second = vm.runInContext('JSON.parse', ctx);
  assert.equal(first, second);
  const result = nativeClone(vm.runInContext('JSON.parse(\'{"adPlacements":[1],"ok":true}\')', ctx));
  assert.deepEqual(result.adPlacements, []);
  assert.equal(result.ok, true);
});

test('JSON.parse strips player ad fields deeply while preserving video details', () => {
  const ctx = makeContext();
  const parsed = nativeClone(vm.runInContext(`JSON.parse(JSON.stringify({
    playerResponse: {
      adPlacements: [{ adPlacementRenderer: { id: 1 } }],
      playerAds: [{ adPlacementRenderer: { id: 2 } }],
      adSlots: [{ adSlotRenderer: { slotId: 'a' } }],
      adBreakHeartbeatParams: 'hb',
      adSignalsInfo: { ads: [] },
      adVideoId: 'ad123',
      streamingData: { formats: [{ itag: 22 }], adPlacements: [{ keepInsideSkip: true }] },
      videoDetails: { videoId: 'organic', title: 'Organic' }
    }
  }))`, ctx));
  const p = parsed.playerResponse;
  assert.equal(p.adPlacements.length, 0);
  assert.equal(p.playerAds.length, 0);
  assert.equal(p.adSlots.length, 0);
  assert.equal(p.adBreakHeartbeatParams, null);
  assert.equal(p.adSignalsInfo, null);
  assert.equal(p.adVideoId, null);
  assert.equal(p.videoDetails.videoId, 'organic');
  assert.equal(p.streamingData.adPlacements.length, 1);
});

test('JSON.parse removes feed ad rows and clamps selection indices', () => {
  const ctx = makeContext();
  const parsed = nativeClone(vm.runInContext(`JSON.parse(JSON.stringify({
    contents: {
      tvBrowseRenderer: {
        content: {
          tvSurfaceContentRenderer: {
            content: {
              sectionListRenderer: {
                selectedIndex: 1,
                initialSelectedIndex: 1,
                contents: [
                  { adSlotRenderer: { slotId: 'top-ad' } },
                  { shelfRenderer: { title: { simpleText: 'Organic' }, content: { horizontalListRenderer: { selectedIndex: 1, initialSelectedIndex: 1, items: [
                    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO_AD', contentId: 'adTile' } },
                    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', contentId: 'real1', onSelectCommand: { watchEndpoint: { videoId: 'real1' } } } }
                  ] } } } }
                ]
              }
            }
          }
        }
      }
    }
  }))`, ctx));
  const surface = parsed.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer;
  const section = surface.content.sectionListRenderer;
  assert.equal(section.contents.length, 1);
  assert.equal(section.selectedIndex, 0);
  assert.equal(section.initialSelectedIndex, 0);
  const list = section.contents[0].shelfRenderer.content.horizontalListRenderer;
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].tileRenderer.contentId, 'real1');
  assert.equal(list.selectedIndex, 0);
  assert.equal(list.initialSelectedIndex, 0);
});

test('JSON.stringify forces isInlinePlaybackNoAd on playbackContext requests', () => {
  const ctx = makeContext();
  const out = vm.runInContext(`JSON.stringify({ playbackContext: { contentPlaybackContext: { currentTimeMs: 5 } }, other: 1 })`, ctx);
  const parsedByNative = JSON.parse(out);
  assert.equal(parsedByNative.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd, true);
  assert.equal(parsedByNative.playbackContext.contentPlaybackContext.currentTimeMs, 5);
});

test('existing ytInitialPlayerResponse and ytInitialData are filtered at install time', () => {
  const initialData = {
    contents: {
      tvBrowseRenderer: {
        content: {
          tvSurfaceContentRenderer: {
            content: {
              sectionListRenderer: {
                contents: [
                  { adSlotRenderer: { slotId: 'x' } },
                  {
                    shelfRenderer: {
                      content: {
                        horizontalListRenderer: {
                          items: [
                            { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO_AD', contentId: 'ad' } },
                            { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', contentId: 'real', onSelectCommand: { watchEndpoint: { videoId: 'real' } } } }
                          ]
                        }
                      }
                    }
                  }
                ]
              }
            }
          }
        }
      }
    }
  };
  const ctx = makeContext({
    ytInitialData: initialData,
    ytInitialPlayerResponse: {
      adPlacements: [{ id: 1 }],
      playerAds: [{ id: 2 }],
      videoDetails: { videoId: 'v1' }
    },
    ytInitialWatchNextResponse: { playerAds: [{ id: 3 }] }
  });
  assert.equal(ctx.ytInitialPlayerResponse.adPlacements.length, 0);
  assert.equal(ctx.ytInitialPlayerResponse.playerAds.length, 0);
  assert.equal(ctx.ytInitialPlayerResponse.videoDetails.videoId, 'v1');
  assert.equal(ctx.ytInitialWatchNextResponse.playerAds.length, 0);
  const section = ctx.ytInitialData.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer;
  assert.equal(section.contents.length, 1);
  const items = section.contents[0].shelfRenderer.content.horizontalListRenderer.items;
  assert.equal(items.length, 1);
  assert.equal(items[0].tileRenderer.contentId, 'real');
});

test('later assignments to ytInitialPlayerResponse and ytInitialData are filtered', () => {
  const ctx = makeContext();
  vm.runInContext(`window.ytInitialPlayerResponse = { adPlacements: [{ id: 1 }], adSlots: [{ id: 2 }], videoDetails: { videoId: 'v2' } };`, ctx);
  assert.equal(ctx.ytInitialPlayerResponse.adPlacements.length, 0);
  assert.equal(ctx.ytInitialPlayerResponse.adSlots.length, 0);
  assert.equal(ctx.ytInitialPlayerResponse.videoDetails.videoId, 'v2');
  vm.runInContext(`window.ytInitialData = { responseContext: {}, top: { tvMastheadRenderer: { t: 1 }, organic: 2 } };`, ctx);
  assert.equal(ctx.ytInitialData.top.tvMastheadRenderer, undefined);
  assert.equal(ctx.ytInitialData.top.organic, 2);
});

test('pendingEarlyBrowse promise resolves with filtered browse response', async () => {
  const ctx = makeContext();
  const early = vm.runInContext(`window.pendingEarlyBrowse = Promise.resolve({
    response: {
      contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: [
        { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO_AD', contentId: 'adTile' } },
        { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', contentId: 'real1', onSelectCommand: { watchEndpoint: { videoId: 'real1' } } } }
      ] } } } } } }
    }
  }); window.pendingEarlyBrowse`, ctx);
  const value = await early;
  const contents =
    value.response.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer
      .content.sectionListRenderer.contents;
  assert.equal(contents.length, 1);
  assert.equal(contents[0].tileRenderer.contentId, 'real1');
});

test('hook exposes v3 API and markers', () => {
  const ctx = makeContext();
  assert.equal(ctx.__ytadblock.version, 3);
  assert.equal(typeof ctx.__ytadblock.stripShortsFromBrowseResponse, 'function');
  assert.equal(typeof ctx.__ytadblock.stripWatchExtras, 'function');
  assert.equal(typeof ctx.__ytadblock.stats.autoplay, 'number');
});

test('real watch-next fixture: captions/comments removed, autoplay blocked, watch-next content preserved', () => {
  const ctx = makeContext();
  ctx.__raw = watchNextRaw;
  const parsed = vm.runInContext('JSON.parse(__raw)', ctx);
  const tc = parsed.transportControls.transportControlsRenderer;
  assert.equal(tc.buttons.some((b) => b.type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_CAPTIONS'), false);
  assert.equal(tc.buttons.length, 16);
  assert.ok(tc.buttons.some((b) => b.type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_PLAYBACK_SETTINGS'));
  assert.ok(tc.buttons.some((b) => b.type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_LIKE_BUTTON'));

  const panels = parsed.engagementPanels;
  assert.equal(panels.length, 5);
  const ids = panels.map((p) => {
    const r = p.engagementPanelSectionListRenderer;
    return r.panelIdentifier || (r.identifier && r.identifier.tag);
  });
  assert.equal(ids.includes('comment-item-section'), false);
  assert.ok(ids.includes('video-description-ep-identifier'));
  const desc = panels.find((p) => p.engagementPanelSectionListRenderer.panelIdentifier === 'video-description-ep-identifier');
  const descItems = desc.engagementPanelSectionListRenderer.content.structuredDescriptionContentRenderer.items;
  assert.equal(descItems.length, 4);
  assert.equal(descItems.every((it) => !it.videoDescriptionCommentsSectionRenderer), true);
  assert.ok(descItems.some((it) => it.expandableVideoDescriptionBodyRenderer));

  const sc = parsed.contents.singleColumnWatchNextResults;
  assert.equal(sc.autoplay, undefined);
  // Pivot watch-next contents must remain visible; only ads/Shorts/autoplay are removed.
  assert.equal(sc.pivot.sectionListRenderer.contents.length, 10);
  const meta = sc.results.results.contents[0].itemSectionRenderer.contents[0];
  assert.ok(meta.videoMetadataRenderer && meta.videoMetadataRenderer.videoId === 'dQw4w9WgXcQ');

  const overlay = parsed.playerOverlays.playerOverlayRenderer;
  assert.equal(overlay.autoplay, undefined);
  assert.equal(overlay.isAutoplayEnabled, false);
  assert.ok(overlay.replay.playerOverlayReplayRenderer);
  assert.equal(parsed.responseContext, parsed.responseContext);
  assert.ok(parsed.currentVideoEndpoint);
});

test('player response captions data and command buttons are stripped', () => {
  const ctx = makeContext();
  const parsed = nativeClone(vm.runInContext(`JSON.parse(JSON.stringify({
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [{ baseUrl: 'https://example/cap', languageCode: 'es' }],
        audioTracks: [{}],
        captionsInitialState: 'CAPTIONS_INITIAL_STATE_ON_REQUIRED',
        translationLanguages: []
      }
    },
    videoDetails: { videoId: 'abc', title: 'Video' },
    streamingData: { formats: [] },
    transportControls: {
      transportControlsRenderer: {
        buttons: [
          { type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_LIKE_BUTTON', button: { buttonRenderer: { icon: { iconType: 'LIKE' } } } },
          { type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_COMMENTS', button: { buttonRenderer: { icon: { iconType: 'COMMENT' } } } },
          { type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_CAPTIONS', button: { toggleButtonRenderer: { defaultIcon: { iconType: 'CAPTIONS' }, defaultServiceEndpoint: { selectSubtitlesTrackCommand: { useDefaultTrack: true } } } } },
          { type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_PLAYBACK_SETTINGS', button: { buttonRenderer: { icon: { iconType: 'SETTINGS' } } } }
        ],
        engagementActions: [
          { type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_COMMENTS', button: { buttonRenderer: { icon: { iconType: 'COMMENTS' } } } },
          { type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_SHARE', button: { buttonRenderer: { icon: { iconType: 'SHARE' } } } }
        ],
        promotedActions: [
          { unknownType: 1, button: { buttonRenderer: { command: { showEngagementPanelEndpoint: { engagementPanel: { engagementPanelSectionListRenderer: { panelIdentifier: 'comment-item-section' } } } } } } }
        ]
      }
    }
  }))`, ctx));
  assert.equal(parsed.captions, undefined);
  assert.equal(parsed.videoDetails.videoId, 'abc');
  assert.ok(parsed.streamingData);
  const tc = parsed.transportControls.transportControlsRenderer;
  assert.deepEqual(tc.buttons.map((b) => b.type), [
    'TRANSPORT_CONTROLS_BUTTON_TYPE_LIKE_BUTTON',
    'TRANSPORT_CONTROLS_BUTTON_TYPE_PLAYBACK_SETTINGS'
  ]);
  assert.deepEqual(tc.engagementActions.map((b) => b.type), ['TRANSPORT_CONTROLS_BUTTON_TYPE_SHARE']);
  assert.equal(tc.promotedActions.length, 0);
});

test('synthetic comments panels, entry points and buttons are removed', () => {
  const ctx = makeContext();
  const parsed = nativeClone(vm.runInContext(`JSON.parse(JSON.stringify({
    engagementPanels: [
      { engagementPanelSectionListRenderer: {
        panelIdentifier: 'comment-item-section',
        header: { engagementPanelTitleHeaderRenderer: { title: { runs: [{ text: 'Comentarios' }] } } },
        content: { sectionListRenderer: { contents: [{ itemSectionRenderer: { sectionIdentifier: 'comment-item-section', contents: [{ commentThreadRenderer: { comment: { commentRenderer: { contentText: { runs: [{ text: 'hi' }] } } } } }] } }] } }
      } },
      { engagementPanelSectionListRenderer: {
        panelIdentifier: 'video-description-ep-identifier',
        content: { structuredDescriptionContentRenderer: { items: [
          { videoDescriptionHeaderRenderer: { title: 'x' } },
          { videoDescriptionCommentsSectionRenderer: { content: { commentsEntryPointRenderer: { commentsEntryPointHeaderRenderer: { headerText: { runs: [{ text: 'Comentarios' }] } } } } } },
          { expandableVideoDescriptionBodyRenderer: { descriptionBodyText: { runs: [{ text: 'desc' }] } } }
        ] } }
      } },
      { engagementPanelSectionListRenderer: {
        identifier: { tag: 'shopping-panel' },
        content: { sectionListRenderer: { contents: [{ itemSectionRenderer: { contents: [{ commentThreadRenderer: {} }] } }] } }
      } },
      { engagementPanelSectionListRenderer: { panelIdentifier: 'music-release-actions-panel', content: { musicReleaseActionsRenderer: {} } } }
    ],
    reelPlayerOverlayRenderer: {
      viewCommentsButton: { buttonRenderer: { icon: { iconType: 'COMMENT' } } },
      buttonBar: { buttonViewModels: [
        { buttonViewModel: { iconName: 'COMMENT', title: 'Comentarios' } },
        { buttonViewModel: { iconName: 'LIKE', title: 'Me gusta' } },
        { iconName: 'COMMENTS' }
      ] },
      likeButton: { likeButtonRenderer: { likesAllowed: true } }
    }
  }))`, ctx));
  assert.equal(parsed.engagementPanels.length, 2);
  const ids = parsed.engagementPanels.map((p) => {
    const r = p.engagementPanelSectionListRenderer;
    return r.panelIdentifier || (r.identifier && r.identifier.tag);
  });
  assert.deepEqual(ids, ['video-description-ep-identifier', 'music-release-actions-panel']);
  const descItems = parsed.engagementPanels[0].engagementPanelSectionListRenderer.content.structuredDescriptionContentRenderer.items;
  assert.equal(descItems.length, 2);
  assert.deepEqual(descItems.map((it) => Object.keys(it)[0]), ['videoDescriptionHeaderRenderer', 'expandableVideoDescriptionBodyRenderer']);
  assert.equal(parsed.reelPlayerOverlayRenderer.viewCommentsButton, undefined);
  assert.equal(parsed.reelPlayerOverlayRenderer.buttonBar.buttonViewModels.length, 1);
  assert.equal(parsed.reelPlayerOverlayRenderer.buttonBar.buttonViewModels[0].buttonViewModel.iconName, 'LIKE');
  assert.ok(parsed.reelPlayerOverlayRenderer.likeButton);
});

test('synthetic browse: Shorts shelves, tiles, lockups, guide entries removed; normal shelves kept', () => {
  const ctx = makeContext();
  const parsed = nativeClone(vm.runInContext(`JSON.parse(JSON.stringify({
    contents: {
      tvBrowseRenderer: {
        content: {
          tvSurfaceContentRenderer: {
            content: {
              sectionListRenderer: {
                selectedIndex: 2,
                initialSelectedIndex: 2,
                contents: [
                  { searchBarRenderer: { searchBoxRenderer: { placeholderText: { simpleText: 'Buscar' } } } },
                  { shelfRenderer: { tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_SHORTS_GRID', headerRenderer: { shelfHeaderRenderer: { title: { simpleText: 'Shorts' } } }, content: { horizontalListRenderer: { items: [
                    { tileRenderer: { style: 'TILE_STYLE_YTLR_SHORTS', contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { reelWatchEndpoint: { videoId: 'sh1' } } } },
                    { tileRenderer: { style: 'TILE_STYLE_YTLR_DEFAULT', contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'v1' } } } }
                  ] } } } },
                  { shelfRenderer: { tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_GRID', headerRenderer: { shelfHeaderRenderer: { title: { simpleText: 'Recomendados' } } }, content: { horizontalListRenderer: { items: [
                    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'r1' } } } },
                    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'r2' } } } }
                  ] } } } },
                  { shelfRenderer: { tvhtml5ShelfRendererType: 'TVHTML5_SHELF_RENDERER_TYPE_GRID', headerRenderer: { shelfHeaderRenderer: { title: { simpleText: 'Música' } } }, content: { horizontalListRenderer: { items: [
                    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'm1' } } } },
                    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'm2' } } } }
                  ] } } } },
                  { shelfRenderer: { icon: { iconType: 'YOUTUBE_SHORTS_FILL_24' }, content: { horizontalListRenderer: { items: [
                    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'x1' } } } }
                  ] } } } },
                  { itemSectionRenderer: { contents: [
                    { reelItemRenderer: { navigationEndpoint: { reelWatchEndpoint: { videoId: 'reel1' } } } },
                    { guideEntryRenderer: { title: { simpleText: 'Shorts' }, icon: { iconType: 'YOUTUBE_SHORTS_FILL_24' }, navigationEndpoint: { browseEndpoint: { browseId: 'FEshorts' } } } }
                  ] } },
                  { shelfRenderer: { headerRenderer: { shelfHeaderRenderer: { title: { simpleText: 'Para ti' } } }, content: { horizontalListRenderer: { items: [
                    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'p1' } } } }
                  ] } } } },
                  { shelfRenderer: { headerRenderer: { shelfHeaderRenderer: { title: { simpleText: 'Novedades' } } }, content: { horizontalListRenderer: { items: [
                    { lockupViewModel: { contentType: 'LOCKUP_CONTENT_TYPE_SHORT', onTap: { innertubeCommand: { reelWatchEndpoint: {} } } } },
                    { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'n1' } } } }
                  ] } } } }
                ]
              }
            }
          }
        }
      }
    },
    guide: { guideRenderer: { items: [
      { guideEntryRenderer: { title: { simpleText: 'Inicio' }, icon: { iconType: 'HOME' }, navigationEndpoint: { browseEndpoint: { browseId: 'FEwhat_to_watch' } } } },
      { guideEntryRenderer: { title: { simpleText: 'Shorts' }, icon: { iconType: 'YOUTUBE_SHORTS_FILL_24' }, navigationEndpoint: { browseEndpoint: { browseId: 'FEshorts' } } } },
      { guideEntryRenderer: { title: { simpleText: 'Suscripciones' }, icon: { iconType: 'SUBSCRIPTIONS' }, navigationEndpoint: { browseEndpoint: { browseId: 'FEsubscriptions' } } } }
    ] } }
  }))`, ctx));
  const section = parsed.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer;
  const titles = section.contents.map((c) => {
    if (c.searchBarRenderer) return 'search';
    if (c.shelfRenderer) {
      const t = c.shelfRenderer.headerRenderer && c.shelfRenderer.headerRenderer.shelfHeaderRenderer && c.shelfRenderer.headerRenderer.shelfHeaderRenderer.title;
      return t && t.simpleText;
    }
    return Object.keys(c)[0];
  });
  // Shorts shelves/entries are removed; normal recommendation shelves are preserved
  // so the home/watch UI does not become empty.
  assert.deepEqual(titles, ['search', 'Recomendados', 'Música', 'Para ti', 'Novedades']);
  assert.equal(section.selectedIndex, 1);
  assert.equal(section.initialSelectedIndex, 1);
  const musicItems = section.contents[2].shelfRenderer.content.horizontalListRenderer.items;
  assert.equal(musicItems.length, 2);
  assert.equal(musicItems[0].tileRenderer.onSelectCommand.watchEndpoint.videoId, 'm1');
  const newsItems = section.contents[4].shelfRenderer.content.horizontalListRenderer.items;
  assert.equal(newsItems.length, 1);
  assert.equal(newsItems[0].tileRenderer.onSelectCommand.watchEndpoint.videoId, 'n1');
  assert.equal(parsed.guide.guideRenderer.items.length, 2);
  assert.deepEqual(parsed.guide.guideRenderer.items.map((e) => e.guideEntryRenderer.title.simpleText), ['Inicio', 'Suscripciones']);
});

test('shorts tile with reelWatchEndpoint and grid style shorts removed; lockup content type removed', () => {
  const ctx = makeContext();
  const parsed = nativeClone(vm.runInContext(`JSON.parse(JSON.stringify({
    contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: [
      { shelfRenderer: { content: { gridRenderer: { style: 'GRID_STYLE_TYPE_SHORTS', items: [{ tileRenderer: { onSelectCommand: { watchEndpoint: { videoId: 'a' } } } }] } } } },
      { shelfRenderer: { content: { gridRenderer: { style: 'GRID_STYLE_TYPE_DEFAULT', items: [
        { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { watchEndpoint: { videoId: 'b' } } } },
        { tileRenderer: { contentType: 'TILE_CONTENT_TYPE_VIDEO', onSelectCommand: { reelWatchEndpoint: { videoId: 'c' } } } }
      ] } } } }
    ] } } } } } }
  }))`, ctx));
  const contents = parsed.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents;
  assert.equal(contents.length, 1);
  const items = contents[0].shelfRenderer.content.gridRenderer.items;
  assert.equal(items.length, 1);
  assert.equal(items[0].tileRenderer.onSelectCommand.watchEndpoint.videoId, 'b');
});

test('filterParsedResponse dedupes with WeakSet and tracks stats', () => {
  const ctx = makeContext();
  const obj = vm.runInContext(`({
    contents: { singleColumnWatchNextResults: { autoplay: { autoplay: { sets: [{ mode: 'NORMAL' }] } }, pivot: { sectionListRenderer: { contents: [{ shelfRenderer: {} }], continuations: [{ nextContinuationData: {} }] } } } },
    playerOverlays: { playerOverlayRenderer: { autoplay: {}, replay: {}, isAutoplayEnabled: true } },
    transportControls: { transportControlsRenderer: { buttons: [{ type: 'TRANSPORT_CONTROLS_BUTTON_TYPE_CAPTIONS' }] } }
  })`, ctx);
  ctx.__obj = obj;
  vm.runInContext('__ytadblock.filterParsedResponse(__obj); __ytadblock.filterParsedResponse(__obj);', ctx);
  assert.equal(obj.contents.singleColumnWatchNextResults.autoplay, undefined);
  // Watch-next contents are preserved; autoplay/overlay/comments/subtitles are removed.
  assert.equal(obj.contents.singleColumnWatchNextResults.pivot.sectionListRenderer.contents.length, 1);
  assert.equal(obj.playerOverlays.playerOverlayRenderer.autoplay, undefined);
  assert.equal(obj.playerOverlays.playerOverlayRenderer.isAutoplayEnabled, false);
  assert.equal(obj.transportControls.transportControlsRenderer.buttons.length, 0);
  assert.equal(ctx.__ytadblock.stats.recommendations, 0);
  assert.ok(ctx.__ytadblock.stats.autoplay >= 2);
  assert.ok(ctx.__ytadblock.stats.subtitles >= 1);
});

test('prepended hook plus real m=base bundle compiles cleanly', () => {
  const patched = hookSource + '\n' + bundleSource;
  new vm.Script(patched, { filename: 'patched_base.js' });
  assert.ok(patched.length > bundleSource.length);
});
