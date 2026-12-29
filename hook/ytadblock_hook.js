/* YouTube TV native response filter v2. Prepended to cached kabuki base bundle.
 * Filters ads, Shorts, recommendations/autoplay, comments and subtitles. */
(function(W) {
  if (!W || W.__ytadblockInstalled) return;
  W.__ytadblockInstalled = true;

  var HOOK_VERSION = 3;

  var AD_KEYS = [
    'adBreakHeartbeatParams',
    'adBreakParams',
    'adPlacements',
    'adSlots',
    'adSignalsInfo',
    'adVideoId',
    'playerAds'
  ];

  var REEL_AD_VIDEO_TYPE = 'REEL_VIDEO_TYPE_AD';
  var VIDEO_TILE_CONTENT_TYPE = 'TILE_CONTENT_TYPE_VIDEO';
  var VIDEO_AD_TILE_CONTENT_TYPE = 'TILE_CONTENT_TYPE_VIDEO_AD';
  var AD_BADGE_STYLE_PATTERN = /^(?:METADATA_|THUMBNAIL_OVERLAY_)?BADGE_STYLE(?:_TYPE)?_AD(?:$|_(?!FREE(?:_|$)))/;

  function makeSet(list) {
    var set = {};
    for (var i = 0; i < list.length; i++) set[list[i]] = true;
    return set;
  }
  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }
  function has(set, key) {
    return Object.prototype.hasOwnProperty.call(set, key);
  }

  var AD_RENDERER = makeSet([
    'adSlotRenderer',
    'tvMastheadRenderer',
    'tvMastheadAutoplayVideoRenderer',
    'promoShelfRenderer',
    'inFeedAdLayoutRenderer',
    'promotedSparklesWebRenderer',
    'promotedSparklesTextSearchRenderer',
    'displayAdRenderer',
    'promotedVideoRenderer',
    'compactPromotedVideoRenderer',
    'adPlacementRenderer',
    'adActionInterstitialRenderer',
    'primetimePromoRenderer',
    'statementBannerRenderer',
    'bannerPromoRenderer',
    'brandVideoSingletonRenderer',
    'brandVideoShelfRenderer',
    'mealbarPromoRenderer',
    'compactPromotedItemRenderer'
  ]);

  var AD_METADATA = makeSet([
    'adBadgeRenderer',
    'adDisclosureBannerViewModel',
    'adSlotMetadata',
    'adClickCommand'
  ]);

  var PROMO_CONTROL = makeSet([
    'dismissButton',
    'dismissAction',
    'dismissCommand',
    'dismissalCommand',
    'actionButton',
    'offerButton',
    'ctaButton',
    'ypcOffersEndpoint',
    'ypcGetOffersEndpoint',
    'openPurchaseFlowCommand',
    'subscriptionOffersEndpoint'
  ]);

  var AD_BADGE_SKIP = makeSet([
    'title',
    'headline',
    'description',
    'accessibility',
    'accessibilityData',
    'menu',
    'trackingParams',
    'clickTrackingParams',
    'loggingDirectives',
    'streamingData',
    'responseContext',
    'thumbnails',
    'serviceTrackingParams'
  ]);

  var SKIP_TRAVERSAL = makeSet([
    'responseContext',
    'serviceTrackingParams',
    'trackingParams',
    'clickTrackingParams',
    'loggingDirectives',
    'streamingData',
    'thumbnails',
    'accessibility',
    'accessibilityData',
    'playbackTracking',
    'videoDetails',
    'microformat',
    'captions',
    'storyboards'
  ]);

  var FEED_LIST = makeSet(['contents', 'items', 'continuationItems']);
  var FEED_CONTAINER = makeSet([
    'horizontalListRenderer',
    'gridRenderer',
    'verticalListRenderer'
  ]);
  var HOLLOWABLE_WRAPPER = makeSet([
    'shelfRenderer',
    'clusterShelfRenderer',
    'itemSectionRenderer',
    'richSectionRenderer',
    'richItemRenderer'
  ]);
  var ORGANIC_SIBLING = makeSet([
    'content',
    'contents',
    'items',
    'shelfRenderer',
    'clusterShelfRenderer',
    'sectionListRenderer',
    'tvSurfaceContentRenderer',
    'horizontalListRenderer',
    'gridRenderer',
    'verticalListRenderer'
  ]);

  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function hasContinuations(obj) {
    return Array.isArray(obj.continuations) && obj.continuations.length > 0;
  }

  function isReelAdEndpoint(endpoint) {
    if (!endpoint || typeof endpoint !== 'object') return false;
    var isAd = endpoint.adClientParams && endpoint.adClientParams.isAd;
    return (
      isAd === true ||
      isAd === 'true' ||
      endpoint.videoType === REEL_AD_VIDEO_TYPE
    );
  }

  function hasExplicitAdMetadata(value, depth) {
    if (!value || typeof value !== 'object' || depth > 14) return false;

    if (Array.isArray(value)) {
      for (var i = 0; i < value.length; i += 1) {
        if (hasExplicitAdMetadata(value[i], depth + 1)) return true;
      }
      return false;
    }

    if (value.contentType === VIDEO_AD_TILE_CONTENT_TYPE) return true;

    for (var key in value) {
      if (!hasOwn(value, key)) continue;
      var child = value[key];
      if (!child) continue;

      if (has(AD_RENDERER, key) || has(AD_METADATA, key)) return true;
      if (has(AD_BADGE_SKIP, key)) continue;

      if (typeof child === 'string') {
        if (
          (key === 'style' || key === 'badgeStyle') &&
          AD_BADGE_STYLE_PATTERN.test(child)
        ) {
          return true;
        }
      } else if (typeof child === 'object') {
        if (hasExplicitAdMetadata(child, depth + 1)) return true;
      }
    }

    return false;
  }

  function hasPromoOrDismissControls(node, depth) {
    if (!node || typeof node !== 'object' || depth > 8) return false;

    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i += 1) {
        if (hasPromoOrDismissControls(node[i], depth + 1)) return true;
      }
      return false;
    }

    for (var key in node) {
      if (!hasOwn(node, key)) continue;
      var child = node[key];
      if (!child) continue;

      if (has(PROMO_CONTROL, key)) return true;
      if (
        key === 'tvhtml5Metadata' ||
        key === 'tileRenderer' ||
        has(SKIP_TRAVERSAL, key)
      ) {
        continue;
      }

      if (
        typeof child === 'object' &&
        hasPromoOrDismissControls(child, depth + 1)
      ) {
        return true;
      }
    }

    return false;
  }

  function getShelfItems(shelf) {
    var content = shelf.content;
    if (isPlainObject(content)) {
      var container =
        content.horizontalListRenderer ||
        content.gridRenderer ||
        content.verticalListRenderer;
      if (isPlainObject(container) && Array.isArray(container.items)) {
        return container.items;
      }
    }
    if (Array.isArray(shelf.items)) return shelf.items;
    if (Array.isArray(shelf.contents)) return shelf.contents;
    return null;
  }

  function isOrganicVideoTile(entry) {
    if (!isPlainObject(entry)) return false;
    var tile = entry.tileRenderer;
    if (!isPlainObject(tile)) return false;
    if (tile.contentType === VIDEO_AD_TILE_CONTENT_TYPE) return false;
    if (hasExplicitAdMetadata(tile, 0)) return false;

    return (
      tile.contentType === VIDEO_TILE_CONTENT_TYPE ||
      (!tile.contentType &&
        Boolean(
          tile.onSelectCommand &&
            tile.onSelectCommand.watchEndpoint &&
            tile.onSelectCommand.watchEndpoint.videoId
        ))
    );
  }

  function isHideLogoUpsellShelf(value) {
    var shelf = value.shelfRenderer || value.clusterShelfRenderer;
    if (
      !isPlainObject(shelf) ||
      !isPlainObject(shelf.tvhtml5Metadata) ||
      shelf.tvhtml5Metadata.hideLogo !== true
    ) {
      return false;
    }

    for (var key in value) {
      if (!hasOwn(value, key)) continue;
      if (
        key !== 'shelfRenderer' &&
        key !== 'clusterShelfRenderer' &&
        has(ORGANIC_SIBLING, key) &&
        value[key]
      ) {
        return false;
      }
    }

    if (hasPromoOrDismissControls(shelf, 0)) return true;

    var items = getShelfItems(shelf);
    if (!items) return !hasContinuations(shelf);

    if (items.length === 0) {
      var container =
        isPlainObject(shelf.content) &&
        (shelf.content.horizontalListRenderer ||
          shelf.content.gridRenderer ||
          shelf.content.verticalListRenderer);
      if (
        hasContinuations(shelf) ||
        (isPlainObject(container) && hasContinuations(container))
      ) {
        return false;
      }
      return true;
    }

    for (var i = 0; i < items.length; i += 1) {
      if (isOrganicVideoTile(items[i])) return false;
    }
    return true;
  }

  function stripYouTubeAds(value, depth) {
    if (!value || typeof value !== 'object' || depth > 8) return false;

    var changed = false;
    var i;
    var key;
    for (i = 0; i < AD_KEYS.length; i += 1) {
      key = AD_KEYS[i];
      if (hasOwn(value, key)) {
        value[key] = Array.isArray(value[key]) ? [] : null;
        changed = true;
      }
    }

    for (key in value) {
      if (!hasOwn(value, key)) continue;
      var child = value[key];
      if (key === 'tvMastheadRenderer') {
        delete value[key];
        changed = true;
        continue;
      }
      if (child && typeof child === 'object' && !has(SKIP_TRAVERSAL, key)) {
        changed = stripYouTubeAds(child, depth + 1) || changed;
      }
    }

    return changed;
  }

  function isAdditionalAdEntry(value) {
    if (!isPlainObject(value)) return false;

    var hasDirectAdRenderer = false;
    var hasOrganicSibling = false;
    for (var key in value) {
      if (!hasOwn(value, key)) continue;
      if (has(AD_RENDERER, key) && value[key]) {
        hasDirectAdRenderer = true;
      } else if (has(ORGANIC_SIBLING, key) && value[key]) {
        hasOrganicSibling = true;
      }
    }

    if (hasDirectAdRenderer && !hasOrganicSibling) return true;
    if (isHideLogoUpsellShelf(value)) return true;

    var tile = value.tileRenderer;
    if (isPlainObject(tile)) {
      if (
        tile.contentType === VIDEO_AD_TILE_CONTENT_TYPE ||
        (tile.content && tile.content.adSlotRenderer) ||
        isReelAdEndpoint(
          tile.onSelectCommand && tile.onSelectCommand.reelWatchEndpoint
        )
      ) {
        return true;
      }
      return hasExplicitAdMetadata(tile, 0);
    }

    var lockup = value.lockupViewModel;
    if (isPlainObject(lockup)) {
      return hasExplicitAdMetadata(lockup, 0);
    }

    var richItem = value.richItemRenderer;
    if (isPlainObject(richItem)) {
      if (richItem.content && richItem.content.adSlotRenderer) return true;
      return hasExplicitAdMetadata(richItem, 0);
    }

    return (
      isReelAdEndpoint(value.command && value.command.reelWatchEndpoint) ||
      isReelAdEndpoint(
        value.onSelectCommand && value.onSelectCommand.reelWatchEndpoint
      ) ||
      isReelAdEndpoint(
        value.navigationEndpoint && value.navigationEndpoint.reelWatchEndpoint
      ) ||
      isReelAdEndpoint(
        value.reelItemRenderer &&
          value.reelItemRenderer.navigationEndpoint &&
          value.reelItemRenderer.navigationEndpoint.reelWatchEndpoint
      )
    );
  }

  function isSingleChildAdHolder(value) {
    if (!isPlainObject(value)) return false;
    var keyCount = 0;
    for (var key in value) {
      if (!hasOwn(value, key)) continue;
      keyCount += 1;
      if (keyCount > 1) return false;
    }
    return keyCount === 1 && isAdditionalAdEntry(value);
  }

  function isClearedLeafItem(entry) {
    if (!isPlainObject(entry)) return false;
    var leaf = entry.tileRenderer || entry.lockupViewModel;
    if (!isPlainObject(leaf)) return false;
    for (var key in entry) {
      if (!hasOwn(entry, key)) continue;
      if (
        key !== 'tileRenderer' &&
        key !== 'lockupViewModel' &&
        key !== 'trackingParams'
      ) {
        return false;
      }
    }
    return true;
  }

  function getPrimaryListKey(owner, ownerKey) {
    if (
      ownerKey === 'horizontalListRenderer' ||
      ownerKey === 'gridRenderer' ||
      ownerKey === 'verticalListRenderer' ||
      ownerKey === 'horizontalListContinuation' ||
      ownerKey === 'gridContinuation'
    ) {
      return 'items';
    }
    if (
      ownerKey === 'sectionListRenderer' ||
      ownerKey === 'itemSectionRenderer' ||
      ownerKey === 'sectionListContinuation'
    ) {
      return 'contents';
    }
    if (ownerKey === 'appendContinuationItemsAction') {
      return 'continuationItems';
    }

    var match = null;
    if (Array.isArray(owner.items)) match = 'items';
    if (Array.isArray(owner.contents)) {
      if (match) return null;
      match = 'contents';
    }
    if (Array.isArray(owner.continuationItems)) {
      if (match) return null;
      match = 'continuationItems';
    }
    return match;
  }

  function adjustSelectionIndices(owner, removedIndex, newLength) {
    if (!isPlainObject(owner)) return;
    var keys = ['selectedIndex', 'initialSelectedIndex'];
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i];
      var current = owner[key];
      if (typeof current !== 'number' || Math.floor(current) !== current) continue;
      if (current < 0) continue;
      var next = current > removedIndex ? current - 1 : current;
      if (newLength <= 0) {
        next = 0;
      } else if (next >= newLength) {
        next = newLength - 1;
      }
      owner[key] = next;
    }
  }

  var FLAG_CHANGED = 1;
  var FLAG_EMPTIED = 2;

  function stripAdditionalNode(value, depth, owner, nodeKey) {
    if (!value || typeof value !== 'object' || depth > 32) return 0;

    var changed = false;
    var i;
    var key;
    var child;
    var result;

    if (Array.isArray(value)) {
      var beforeLength = value.length;
      for (i = value.length - 1; i >= 0; i -= 1) {
        var entry = value[i];
        if (isAdditionalAdEntry(entry)) {
          value.splice(i, 1);
          adjustSelectionIndices(owner, i, value.length);
          changed = true;
        } else if (!isClearedLeafItem(entry)) {
          result = stripAdditionalNode(entry, depth + 1, null, null);
          if (result & FLAG_CHANGED) changed = true;
          if (result & FLAG_EMPTIED) {
            value.splice(i, 1);
            adjustSelectionIndices(owner, i, value.length);
            changed = true;
          }
        }
      }

      var arrayFlags = changed ? FLAG_CHANGED : 0;
      if (changed && beforeLength > 0 && value.length === 0) {
        arrayFlags |= FLAG_EMPTIED;
      }
      return arrayFlags;
    }

    var listEmptied = false;
    var contentEmptied = false;
    var wrapperEmptied = false;
    var primaryListKey =
      hasOwn(value, 'selectedIndex') || hasOwn(value, 'initialSelectedIndex')
        ? getPrimaryListKey(value, nodeKey)
        : null;

    for (key in value) {
      if (!hasOwn(value, key)) continue;

      if (has(AD_RENDERER, key)) {
        delete value[key];
        changed = true;
        continue;
      }
      if (has(SKIP_TRAVERSAL, key)) continue;

      child = value[key];
      if (!child || typeof child !== 'object') continue;

      if (
        (key === 'content' || key === 'header') &&
        isSingleChildAdHolder(child)
      ) {
        delete value[key];
        changed = true;
        if (key === 'content') contentEmptied = true;
        continue;
      }

      var childOwner =
        Array.isArray(child) && primaryListKey === key ? value : null;
      result = stripAdditionalNode(child, depth + 1, childOwner, key);

      if (result & FLAG_CHANGED) changed = true;
      if (result & FLAG_EMPTIED) {
        if (Array.isArray(child) && has(FEED_LIST, key)) {
          listEmptied = true;
        } else if (key === 'content' || has(FEED_CONTAINER, key)) {
          contentEmptied = true;
        } else if (has(HOLLOWABLE_WRAPPER, key)) {
          wrapperEmptied = true;
        }
      }
    }

    var emptied = false;
    if (nodeKey === 'content') {
      emptied = contentEmptied;
    } else if (has(FEED_CONTAINER, nodeKey)) {
      emptied = listEmptied && !hasContinuations(value);
    } else if (has(HOLLOWABLE_WRAPPER, nodeKey)) {
      emptied = (listEmptied || contentEmptied) && !hasContinuations(value);
    } else if (nodeKey === null) {
      emptied = wrapperEmptied;
    }

    var flags = changed ? FLAG_CHANGED : 0;
    if (emptied) flags |= FLAG_EMPTIED;
    return flags;
  }

  function stripAdditionalYouTubeAds(value, depth) {
    return Boolean(stripAdditionalNode(value, depth || 0, null, null) & FLAG_CHANGED);
  }

  /* ------------------------------------------------------------------ *
   * Shorts filter (ported from cobalt-adfree shorts-response-filter).
   * ------------------------------------------------------------------ */

  var SHORTS_RESPONSE_KEYS = makeSet([
    'reelShelfRenderer',
    'reelShelfViewModel',
    'shortsShelfRenderer',
    'shortsLockupViewModel',
    'reelItemRenderer'
  ]);
  var TV_SHORTS_SHELF_TYPES = makeSet([
    'TVHTML5_SHELF_RENDERER_TYPE_SHORTS',
    'TVHTML5_SHELF_RENDERER_TYPE_SHORTS_GRID'
  ]);
  var SHORTS_ICON_TYPE = 'YOUTUBE_SHORTS_FILL_24';
  var SHORTS_LOCKUP_CONTENT_TYPE = 'LOCKUP_CONTENT_TYPE_SHORT';
  var SHORTS_TILE_STYLE = 'TILE_STYLE_YTLR_SHORTS';
  var SHORTS_TILE_CONTENT_TYPE = 'TILE_CONTENT_TYPE_SHORTS';
  var SHORTS_TILE_RENDERER_TYPE = 'TVHTML5_TILE_RENDERER_TYPE_SHORTS';
  var SHORTS_GRID_STYLE = 'GRID_STYLE_TYPE_SHORTS';
  var SHORTS_HOLLOW_WRAPPER_KEYS = makeSet([
    'shelfRenderer',
    'itemSectionRenderer',
    'richSectionRenderer',
    'richItemRenderer'
  ]);
  var SHORTS_SHELF_LIST_KEYS = makeSet([
    'horizontalListRenderer',
    'gridRenderer',
    'verticalListRenderer',
    'expandedShelfContentsRenderer'
  ]);
  var SHORTS_PRIMARY_LIST_KEYS = ['items', 'contents', 'continuationItems'];

  function isShortsPath(value) {
    if (typeof value !== 'string') return false;
    var path = value.split(/[?#]/, 1)[0];
    return (
      path === '/shorts' ||
      path.indexOf('/shorts/') === 0 ||
      path === '/feed/shorts' ||
      path.indexOf('/feed/shorts/') === 0 ||
      path === 'https://www.youtube.com/shorts' ||
      path.indexOf('https://www.youtube.com/shorts/') === 0 ||
      path === 'https://www.youtube.com/feed/shorts' ||
      path.indexOf('https://www.youtube.com/feed/shorts/') === 0 ||
      path === 'http://www.youtube.com/shorts' ||
      path.indexOf('http://www.youtube.com/shorts/') === 0 ||
      path === 'http://www.youtube.com/feed/shorts' ||
      path.indexOf('http://www.youtube.com/feed/shorts/') === 0
    );
  }

  function isShortsReelEndpoint(endpoint) {
    return isPlainObject(endpoint);
  }

  function isShortsEndpoint(endpoint) {
    if (!endpoint || typeof endpoint !== 'object') return false;
    var path =
      endpoint.commandMetadata &&
      endpoint.commandMetadata.webCommandMetadata &&
      endpoint.commandMetadata.webCommandMetadata.url;
    var browseId =
      endpoint.browseEndpoint && endpoint.browseEndpoint.browseId;
    return Boolean(
      isShortsPath(path) ||
        browseId === 'FEshorts' ||
        isShortsReelEndpoint(endpoint.reelWatchEndpoint)
    );
  }

  function hasShortsResponseKey(value) {
    for (var key in SHORTS_RESPONSE_KEYS) {
      if (hasOwn(SHORTS_RESPONSE_KEYS, key) && hasOwn(value, key)) return true;
    }
    return false;
  }

  function isShortsLockupViewModel(lockup) {
    if (!isPlainObject(lockup)) return false;
    if (lockup.contentType === SHORTS_LOCKUP_CONTENT_TYPE) return true;

    var rendererOnTap =
      lockup.rendererContext &&
      lockup.rendererContext.commandContext &&
      lockup.rendererContext.commandContext.onTap;
    var directOnTap = lockup.onTap;

    return Boolean(
      isShortsEndpoint(rendererOnTap && rendererOnTap.innertubeCommand) ||
        isShortsEndpoint(rendererOnTap) ||
        isShortsEndpoint(directOnTap && directOnTap.innertubeCommand) ||
        isShortsEndpoint(directOnTap)
    );
  }

  function isTvShortsTile(tile) {
    if (!isPlainObject(tile)) return false;
    return Boolean(
      tile.style === SHORTS_TILE_STYLE ||
        tile.contentType === SHORTS_TILE_CONTENT_TYPE ||
        tile.tvhtml5ShelfRendererType === SHORTS_TILE_RENDERER_TYPE ||
        tile.tvhtml5TileRendererType === SHORTS_TILE_RENDERER_TYPE ||
        isShortsEndpoint(tile.onSelectCommand) ||
        isShortsEndpoint(tile.navigationEndpoint)
    );
  }

  function hasShortsLink(value, content) {
    return Boolean(
      isShortsEndpoint(value.navigationEndpoint) ||
        isShortsEndpoint(
          value.guideEntryRenderer &&
            value.guideEntryRenderer.navigationEndpoint
        ) ||
        isShortsEndpoint(value.onSelectCommand) ||
        isShortsEndpoint(value.command) ||
        isShortsEndpoint(
          value.videoRenderer && value.videoRenderer.navigationEndpoint
        ) ||
        isShortsEndpoint(
          content &&
            content.videoRenderer &&
            content.videoRenderer.navigationEndpoint
        ) ||
        isShortsEndpoint(
          content &&
            content.shortsLockupViewModel &&
            content.shortsLockupViewModel.onTap
        )
    );
  }

  function isShortsShelfObject(shelf) {
    if (!isPlainObject(shelf)) return false;
    if (has(TV_SHORTS_SHELF_TYPES, shelf.tvhtml5ShelfRendererType)) return true;
    if (isPlainObject(shelf.icon) && shelf.icon.iconType === SHORTS_ICON_TYPE) {
      return true;
    }
    var content = shelf.content;
    if (isPlainObject(content)) {
      if (
        isPlainObject(content.gridRenderer) &&
        content.gridRenderer.style === SHORTS_GRID_STYLE
      ) {
        return true;
      }
      if (
        isPlainObject(content.horizontalListRenderer) &&
        content.horizontalListRenderer.style === SHORTS_GRID_STYLE
      ) {
        return true;
      }
    }
    if (shelf.style === SHORTS_GRID_STYLE) return true;
    return false;
  }

  function isTvShortsShelf(value) {
    if (!isPlainObject(value)) return false;
    return Boolean(
      isShortsShelfObject(value.shelfRenderer) ||
        isShortsShelfObject(value.richShelfRenderer) ||
        isShortsShelfObject(value.clusterShelfRenderer) ||
        (isPlainObject(value.gridRenderer) &&
          value.gridRenderer.style === SHORTS_GRID_STYLE)
    );
  }

  function isTvShortsGuideEntry(value) {
    if (!isPlainObject(value)) return false;
    var entry = value.guideEntryRenderer;
    if (!isPlainObject(entry)) return false;
    return Boolean(
      (isPlainObject(entry.icon) && entry.icon.iconType === SHORTS_ICON_TYPE) ||
        isShortsEndpoint(entry.navigationEndpoint) ||
        isShortsReelEndpoint(
          entry.navigationEndpoint && entry.navigationEndpoint.reelWatchEndpoint
        )
    );
  }

  function hasShortsNonEmptyContinuations(node) {
    return Boolean(node && Array.isArray(node.continuations) && node.continuations.length > 0);
  }

  function isShortsEmptyContentSlot(content, depth) {
    if (!content || typeof content !== 'object' || depth > 6) return false;
    if (hasShortsNonEmptyContinuations(content)) return false;
    if (Array.isArray(content)) return content.length === 0;
    for (var key in content) {
      if (!hasOwn(content, key)) continue;
      if (key === 'trackingParams' || key === 'continuations') continue;
      if (!isShortsEmptyRenderer(content[key], depth + 1, key)) return false;
    }
    return true;
  }

  function isShortsEmptyRenderer(renderer, depth, rendererKey) {
    if (!renderer || typeof renderer !== 'object' || depth > 6) return false;
    if (
      !has(SHORTS_SHELF_LIST_KEYS, rendererKey) &&
      hasShortsNonEmptyContinuations(renderer)
    ) {
      return false;
    }
    var checkedContainer = false;
    if (Array.isArray(renderer.items)) {
      if (renderer.items.length > 0) return false;
      checkedContainer = true;
    }
    if (Array.isArray(renderer.contents)) {
      if (renderer.contents.length > 0) return false;
      checkedContainer = true;
    }
    if (renderer.content && typeof renderer.content === 'object' && !Array.isArray(renderer.content)) {
      if (!isShortsEmptyContentSlot(renderer.content, depth + 1)) return false;
      checkedContainer = true;
    }
    return checkedContainer;
  }

  function isHollowWrapperEntry(entry) {
    if (!isPlainObject(entry)) return false;
    var matchedWrapper = false;
    for (var key in entry) {
      if (!hasOwn(entry, key)) continue;
      if (key === 'trackingParams') continue;
      if (!has(SHORTS_HOLLOW_WRAPPER_KEYS, key)) return false;
      if (!isShortsEmptyRenderer(entry[key], 0, key)) return false;
      matchedWrapper = true;
    }
    return matchedWrapper;
  }

  function getShortsPrimaryListKey(obj) {
    for (var i = 0; i < SHORTS_PRIMARY_LIST_KEYS.length; i += 1) {
      var key = SHORTS_PRIMARY_LIST_KEYS[i];
      if (Array.isArray(obj[key])) return key;
    }
    return null;
  }

  function adjustShortsSelectedIndex(index, removedIndices, newLength) {
    if (typeof index !== 'number' || Math.floor(index) !== index || index < 0) {
      return index;
    }
    var removedBefore = 0;
    for (var i = 0; i < removedIndices.length; i += 1) {
      if (removedIndices[i] < index) removedBefore += 1;
    }
    var shifted = Math.max(0, index - removedBefore);
    if (newLength <= 0) return 0;
    return Math.min(shifted, newLength - 1);
  }

  function isShortsResponseEntry(value) {
    if (!isPlainObject(value)) return false;
    var content =
      (value.richItemRenderer && value.richItemRenderer.content) ||
      (value.tileRenderer && value.tileRenderer.content) ||
      value.content;
    return Boolean(
      isTvShortsShelf(value) ||
        isTvShortsGuideEntry(value) ||
        isTvShortsTile(value.tileRenderer) ||
        (content && isTvShortsTile(content.tileRenderer)) ||
        isShortsLockupViewModel(value.lockupViewModel) ||
        (content && isShortsLockupViewModel(content.lockupViewModel)) ||
        isShortsLockupViewModel(value) ||
        hasShortsResponseKey(value) ||
        (content && content.shortsLockupViewModel) ||
        (content && content.reelItemRenderer) ||
        hasShortsLink(value, content)
    );
  }

  function stripShortsFromArray(list, depth, removedIndices) {
    var changed = false;
    for (var i = list.length - 1; i >= 0; i -= 1) {
      var entry = list[i];
      if (isShortsResponseEntry(entry)) {
        list.splice(i, 1);
        changed = true;
        if (removedIndices) removedIndices.push(i);
        continue;
      }
      var childChanged = stripShortsFromBrowseResponse(entry, depth + 1);
      if (childChanged) {
        changed = true;
        if (isHollowWrapperEntry(entry)) {
          list.splice(i, 1);
          if (removedIndices) removedIndices.push(i);
        }
      }
    }
    return changed;
  }

  function stripShortsFromBrowseResponse(value, depth) {
    if (!value || typeof value !== 'object' || depth > 32) return false;
    if (Array.isArray(value)) {
      return stripShortsFromArray(value, depth, null);
    }

    var changed = false;
    var hasSelectedIndex =
      typeof value.selectedIndex === 'number' ||
      typeof value.initialSelectedIndex === 'number';
    var primaryListKey = hasSelectedIndex ? getShortsPrimaryListKey(value) : null;

    for (var key in value) {
      if (!hasOwn(value, key)) continue;
      if (has(SHORTS_RESPONSE_KEYS, key)) {
        delete value[key];
        changed = true;
        continue;
      }
      if (key === primaryListKey) {
        var removedIndices = [];
        var listChanged = stripShortsFromArray(value[key], depth + 1, removedIndices);
        if (listChanged) {
          changed = true;
          if (removedIndices.length > 0) {
            if (typeof value.selectedIndex === 'number') {
              value.selectedIndex = adjustShortsSelectedIndex(
                value.selectedIndex,
                removedIndices,
                value[key].length
              );
            }
            if (typeof value.initialSelectedIndex === 'number') {
              value.initialSelectedIndex = adjustShortsSelectedIndex(
                value.initialSelectedIndex,
                removedIndices,
                value[key].length
              );
            }
          }
        }
        continue;
      }
      if (stripShortsFromBrowseResponse(value[key], depth + 1)) {
        changed = true;
      }
    }
    return changed;
  }

  /* ------------------------------------------------------------------ *
   * Recommendations / autoplay / comments / subtitles.
   * ------------------------------------------------------------------ */

  var COMMENT_PANEL_ID = 'comment-item-section';
  var COMMENT_ICON_TYPES = makeSet([
    'COMMENTS',
    'COMMENT',
    'COMMENTS_FILLED',
    'COMMENT_FILLED'
  ]);
  var CAPTION_ICON_TYPES = makeSet([
    'CAPTIONS',
    'CAPTIONS_FILLED',
    'SUBTITLES',
    'SUBTITLES_FILLED',
    'CLOSED_CAPTION',
    'CC'
  ]);
  var COMMENT_RENDERER_KEYS = makeSet([
    'videoDescriptionCommentsSectionRenderer',
    'commentsEntryPointHeaderRenderer',
    'commentsEntryPointRenderer',
    'commentThreadRenderer',
    'commentRenderer',
    'commentViewModel',
    'commentRepliesRenderer',
    'commentsHeaderRenderer',
    'commentActionButtonsRenderer',
    'commentCreationEntryPointRenderer',
    'commentsSimpleboxRenderer',
    'commentModerationRenderer',
    'commentsLockedRenderer',
    'commentSectionRenderer',
    'commentDialogRenderer'
  ]);
  var COMMENT_PANEL_BODY_KEYS = makeSet([
    'commentThreadRenderer',
    'commentRenderer',
    'commentViewModel',
    'commentRepliesRenderer',
    'commentsHeaderRenderer',
    'commentCreationEntryPointRenderer',
    'commentsSimpleboxRenderer',
    'commentModerationRenderer',
    'commentsLockedRenderer',
    'commentSectionRenderer',
    'commentDialogRenderer'
  ]);
  var SUBTITLE_KEY_SET = makeSet([
    'playerCaptionsTracklistRenderer',
    'captionsInitialState',
    'selectSubtitlesTrackCommand',
    'captionTracks',
    'translationLanguages',
    'captionTrackIndices'
  ]);
  var AUTOPLAY_OVERLAY_MARKER = 'playerOverlayAutoplayRenderer';
  var RECOMMENDATION_TITLE_PATTERNS = [
    /recomendad/i,
    /recommended/i,
    /recommend/i,
    /para\s+ti\b/i,
    /para\s+voc[eê]/i,
    /for\s+you\b/i,
    /a\s+continuaci[oó]n/i,
    /up\s+next/i,
    /seguir\s+viendo/i,
    /continuar\s+viendo/i,
    /continue\s+watching/i,
    /relacionad/i,
    /related/i,
    /videos?\s+similares/i,
    /similar\s+videos?/i,
    /m[aá]s\s+videos?/i,
    /more\s+videos?/i,
    /porque\s+te/i,
    /porque\s+viste/i,
    /porque\s+voc[eê]/i,
    /because\s+you/i,
    /m[aá]s\s+como\s+esto/i,
    /more\s+like\s+this/i,
    /\bmezclas?\b/i,
    /\bmixes?\b/i
  ];

  function containsIconField(node, field, iconSet, depth) {
    if (!node || typeof node !== 'object' || depth > 8) return false;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i += 1) {
        if (containsIconField(node[i], field, iconSet, depth + 1)) return true;
      }
      return false;
    }
    if (typeof node[field] === 'string' && has(iconSet, node[field])) return true;
    for (var key in node) {
      if (!hasOwn(node, key)) continue;
      if (key === 'streamingData' || key === 'videoDetails' || key === 'responseContext') continue;
      var child = node[key];
      if (child && typeof child === 'object' && containsIconField(child, field, iconSet, depth + 1)) {
        return true;
      }
    }
    return false;
  }

  function hasAnyKeyDeep(node, keySet, depth, maxDepth) {
    if (!node || typeof node !== 'object' || depth > maxDepth) return false;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i += 1) {
        if (hasAnyKeyDeep(node[i], keySet, depth + 1, maxDepth)) return true;
      }
      return false;
    }
    for (var key in node) {
      if (!hasOwn(node, key)) continue;
      if (has(keySet, key) && node[key]) return true;
      var child = node[key];
      if (child && typeof child === 'object' && hasAnyKeyDeep(child, keySet, depth + 1, maxDepth)) {
        return true;
      }
    }
    return false;
  }

  function containsStringDeep(node, needle, depth, maxDepth) {
    if (node === null || node === undefined || depth > maxDepth) return false;
    if (typeof node === 'string') return node.indexOf(needle) >= 0;
    if (typeof node !== 'object') return false;
    if (Array.isArray(node)) {
      for (var i = 0; i < node.length; i += 1) {
        if (containsStringDeep(node[i], needle, depth + 1, maxDepth)) return true;
      }
      return false;
    }
    for (var key in node) {
      if (!hasOwn(node, key)) continue;
      if (key.indexOf(needle) >= 0) return true;
      var child = node[key];
      if (typeof child === 'string') {
        if (child.indexOf(needle) >= 0) return true;
      } else if (child && typeof child === 'object' && containsStringDeep(child, needle, depth + 1, maxDepth)) {
        return true;
      }
    }
    return false;
  }

  function getPanelId(panel) {
    if (!isPlainObject(panel)) return '';
    if (typeof panel.panelIdentifier === 'string') return panel.panelIdentifier;
    if (isPlainObject(panel.identifier) && typeof panel.identifier.tag === 'string') {
      return panel.identifier.tag;
    }
    return '';
  }

  function isCommentPanelEntry(entry) {
    if (!isPlainObject(entry)) return false;
    var panel = null;
    if (isPlainObject(entry.engagementPanelSectionListRenderer)) {
      panel = entry.engagementPanelSectionListRenderer;
    } else if (
      typeof entry.panelIdentifier === 'string' ||
      (isPlainObject(entry.identifier) && typeof entry.identifier.tag === 'string')
    ) {
      panel = entry;
    }
    if (!panel) return false;
    var id = getPanelId(panel);
    if (id && id.toLowerCase().indexOf('comment') >= 0) return true;
    if (panel.targetId && String(panel.targetId).toLowerCase().indexOf('comment') >= 0) {
      return true;
    }
    if (hasAnyKeyDeep(panel.content, COMMENT_PANEL_BODY_KEYS, 0, 12)) return true;
    return false;
  }

  function entryHasKey(entry, keySet) {
    if (!isPlainObject(entry)) return false;
    for (var key in entry) {
      if (hasOwn(entry, key) && has(keySet, key) && entry[key]) return true;
    }
    return false;
  }

  function isTransportLikeEntry(entry) {
    if (!isPlainObject(entry)) return false;
    if (typeof entry.type === 'string' && entry.type.indexOf('TRANSPORT_CONTROLS_BUTTON_TYPE_') === 0) {
      return true;
    }
    return isPlainObject(entry.button) || isPlainObject(entry.toggleButtonRenderer);
  }

  function isTransportButtonToRemove(entry) {
    if (!isPlainObject(entry)) return false;
    var type = entry.type;
    if (
      type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_COMMENTS' ||
      type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_CAPTIONS'
    ) {
      return true;
    }
    if (containsIconField(entry, 'iconType', COMMENT_ICON_TYPES, 0)) return true;
    if (containsIconField(entry, 'iconType', CAPTION_ICON_TYPES, 0)) return true;
    if (hasAnyKeyDeep(entry, SUBTITLE_KEY_SET, 0, 8)) return true;
    if (containsStringDeep(entry, COMMENT_PANEL_ID, 0, 6)) return true;
    return false;
  }

  function isCommentButtonViewModelEntry(entry) {
    if (!isPlainObject(entry)) return false;
    if (containsIconField(entry, 'iconName', COMMENT_ICON_TYPES, 0)) return true;
    if (containsIconField(entry, 'iconType', COMMENT_ICON_TYPES, 0)) return true;
    return false;
  }

  function isWatchExtrasEntryToRemove(entry) {
    if (!isPlainObject(entry)) return false;
    if (entryHasKey(entry, COMMENT_RENDERER_KEYS)) return true;
    if (hasOwn(entry, 'autoplaySwitchButtonRenderer') && entry.autoplaySwitchButtonRenderer) {
      return true;
    }
    if (isCommentPanelEntry(entry)) return true;
    return false;
  }

  function hasShelfTitlePattern(value) {
    if (!isPlainObject(value)) return false;
    var candidates = [];
    function collect(node, depth) {
      if (!node || typeof node !== 'object' || depth > 5) return;
      if (typeof node.simpleText === 'string') candidates.push(node.simpleText);
      if (Array.isArray(node.runs)) {
        for (var r = 0; r < node.runs.length; r += 1) {
          var run = node.runs[r];
          if (run && typeof run.text === 'string') candidates.push(run.text);
        }
      }
      if (node.title) collect(node.title, depth + 1);
      if (node.headerRenderer) collect(node.headerRenderer, depth + 1);
      if (node.header) collect(node.header, depth + 1);
      if (node.shelfHeaderRenderer) collect(node.shelfHeaderRenderer, depth + 1);
      if (node.richShelfHeaderRenderer) collect(node.richShelfHeaderRenderer, depth + 1);
    }
    if (value.shelfRenderer) collect(value.shelfRenderer.headerRenderer || value.shelfRenderer.header || value.shelfRenderer, 0);
    if (value.richShelfRenderer) collect(value.richShelfRenderer.headerRenderer || value.richShelfRenderer.header || value.richShelfRenderer, 0);
    if (value.richSectionRenderer) collect(value.richSectionRenderer, 0);
    if (value.clusterShelfRenderer) collect(value.clusterShelfRenderer.headerRenderer || value.clusterShelfRenderer.header || value.clusterShelfRenderer, 0);
    if (value.headerRenderer) collect(value.headerRenderer, 0);
    if (value.title) collect(value.title, 0);
    for (var i = 0; i < candidates.length; i += 1) {
      var text = candidates[i];
      if (!text || !text.replace(/\s+/g, '')) continue;
      for (var p = 0; p < RECOMMENDATION_TITLE_PATTERNS.length; p += 1) {
        if (RECOMMENDATION_TITLE_PATTERNS[p].test(text)) return true;
      }
    }
    return false;
  }

  function isRecommendationShelfEntry(entry) {
    // Disabled: title-pattern shelf removal was too aggressive and blanked the
    // watch-next/home UI. Autoplay/endScreen are blocked explicitly elsewhere.
    // Keep function for future targeted use.
    return false;
  }

  function stripWatchExtrasNode(value, depth, owner, nodeKey) {
    if (!value || typeof value !== 'object' || depth > 32) return 0;
    var changed = false;
    var i;
    var key;
    var child;
    var result;

    if (Array.isArray(value)) {
      var beforeLength = value.length;
      for (i = value.length - 1; i >= 0; i -= 1) {
        var entry = value[i];
        if (
          isWatchExtrasEntryToRemove(entry) ||
          (isTransportLikeEntry(entry) && isTransportButtonToRemove(entry)) ||
          isCommentButtonViewModelEntry(entry) ||
          isRecommendationShelfEntry(entry)
        ) {
          if (isCommentPanelEntry(entry) || entryHasKey(entry, COMMENT_RENDERER_KEYS) || isCommentButtonViewModelEntry(entry) || containsStringDeep(entry, COMMENT_PANEL_ID, 0, 6)) stats.comments += 1;
          if (isTransportButtonToRemove(entry) && (containsIconField(entry, 'iconType', CAPTION_ICON_TYPES, 0) || entry.type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_CAPTIONS' || hasAnyKeyDeep(entry, SUBTITLE_KEY_SET, 0, 8))) stats.subtitles += 1;
          if (isTransportButtonToRemove(entry) && (containsIconField(entry, 'iconType', COMMENT_ICON_TYPES, 0) || entry.type === 'TRANSPORT_CONTROLS_BUTTON_TYPE_COMMENTS')) stats.comments += 1;
          value.splice(i, 1);
          adjustSelectionIndices(owner, i, value.length);
          changed = true;
          continue;
        }
        result = stripWatchExtrasNode(entry, depth + 1, null, null);
        if (result & FLAG_CHANGED) changed = true;
      }
      var arrayFlags = changed ? FLAG_CHANGED : 0;
      if (changed && beforeLength > 0 && value.length === 0) {
        arrayFlags |= FLAG_EMPTIED;
      }
      return arrayFlags;
    }

    for (key in value) {
      if (!hasOwn(value, key)) continue;

      if (key === 'viewCommentsButton') {
        delete value[key];
        changed = true;
        stats.comments += 1;
        continue;
      }
      if (has(COMMENT_RENDERER_KEYS, key)) {
        delete value[key];
        changed = true;
        stats.comments += 1;
        continue;
      }
      if (key === 'captions' && isPlainObject(value[key])) {
        if (
          hasOwn(value[key], 'playerCaptionsTracklistRenderer') ||
          hasOwn(value[key], 'captionTracks') ||
          hasOwn(value[key], 'captionsInitialState')
        ) {
          delete value[key];
          changed = true;
          stats.subtitles += 1;
          continue;
        }
      }
      if (has(SUBTITLE_KEY_SET, key)) {
        delete value[key];
        changed = true;
        stats.subtitles += 1;
        continue;
      }
      if (key === 'autoplaySwitchButtonRenderer') {
        delete value[key];
        changed = true;
        stats.autoplay += 1;
        continue;
      }

      child = value[key];
      if (!child || typeof child !== 'object') continue;

      if (key === 'singleColumnWatchNextResults' && isPlainObject(child)) {
        if (hasOwn(child, 'autoplay')) {
          delete child.autoplay;
          changed = true;
          stats.autoplay += 1;
        }
        // Keep pivot recommendation contents visible. Shorts/ad filters remove
        // unwanted items individually; wiping the whole list leaves the watch page
        // empty below the video.
      } else if (key === 'twoColumnWatchNextResults' && isPlainObject(child)) {
        if (hasOwn(child, 'autoplay')) {
          delete child.autoplay;
          changed = true;
          stats.autoplay += 1;
        }
        if (hasOwn(child, 'endScreen')) {
          delete child.endScreen;
          changed = true;
          stats.autoplay += 1;
        }
        // Keep secondary recommendation results visible; item-level filters
        // remove Shorts/ad entries without blanking the watch-next column.
      } else if (key === 'playerOverlayRenderer' && isPlainObject(child)) {
        if (hasOwn(child, 'autoplay')) {
          delete child.autoplay;
          changed = true;
          stats.autoplay += 1;
        }
        if (hasOwn(child, 'endScreen')) {
          delete child.endScreen;
          changed = true;
          stats.autoplay += 1;
        }
        if (child.isAutoplayEnabled !== false) {
          child.isAutoplayEnabled = false;
          changed = true;
          stats.autoplay += 1;
        }
      } else if (key === 'reelPlayerOverlayRenderer' && isPlainObject(child)) {
        if (hasOwn(child, 'viewCommentsButton')) {
          delete child.viewCommentsButton;
          changed = true;
        }
      }

      if (has(SKIP_TRAVERSAL, key) && key !== 'captions') continue;
      result = stripWatchExtrasNode(child, depth + 1, null, key);
      if (result & FLAG_CHANGED) changed = true;
    }

    return changed ? FLAG_CHANGED : 0;
  }

  function stripWatchExtras(value) {
    return Boolean(stripWatchExtrasNode(value, 0, null, null) & FLAG_CHANGED);
  }

  var filteredResponses = typeof WeakSet === 'function' ? new WeakSet() : null;
  var stats = {
    parsed: 0,
    props: 0,
    adEntries: 0,
    adFields: 0,
    shorts: 0,
    recommendations: 0,
    comments: 0,
    subtitles: 0,
    autoplay: 0,
    errors: 0
  };

  function filterParsedResponse(value) {
    if (!value || typeof value !== 'object') return value;
    if (filteredResponses && filteredResponses.has(value)) return value;

    try {
      if (stripAdditionalYouTubeAds(value, 0)) stats.adEntries += 1;
      if (stripYouTubeAds(value, 0)) stats.adFields += 1;
    } catch (error) {
      stats.errors += 1;
    }
    try {
      if (stripShortsFromBrowseResponse(value, 0)) stats.shorts += 1;
    } catch (error) {
      stats.errors += 1;
    }
    try {
      stripWatchExtras(value);
    } catch (error) {
      stats.errors += 1;
    }

    if (filteredResponses) {
      try {
        filteredResponses.add(value);
      } catch (error) {}
    }
    return value;
  }

  function filterInitialObject(candidate) {
    if (!candidate || typeof candidate !== 'object') return candidate;
    try {
      filterParsedResponse(candidate);
      stats.props += 1;
    } catch (error) {
      stats.errors += 1;
    }
    return candidate;
  }

  function filterEarlyBrowsePayload(early) {
    if (!early || typeof early !== 'object') return early;
    try {
      var target =
        early.response && typeof early.response === 'object'
          ? early.response
          : early;
      filterParsedResponse(target);
      stats.props += 1;
    } catch (error) {
      stats.errors += 1;
    }
    return early;
  }

  function wrapPendingEarlyBrowse(candidate) {
    if (
      !candidate ||
      typeof candidate !== 'object' ||
      typeof candidate.then !== 'function'
    ) {
      return candidate;
    }
    try {
      var wrapped = candidate.then(filterEarlyBrowsePayload);
      if (wrapped && typeof wrapped.then === 'function') {
        wrapped.then(undefined, function() {});
      }
      return wrapped;
    } catch (error) {
      stats.errors += 1;
      return candidate;
    }
  }

  function installWindowProperty(name, transform) {
    try {
      var descriptor = Object.getOwnPropertyDescriptor(W, name);
      if (descriptor && descriptor.configurable === false) {
        if (descriptor.get || descriptor.set) {
          try {
            var existing = W[name];
            if (existing !== undefined) transform(existing);
          } catch (error) {}
        } else if (W[name] !== undefined) {
          transform(W[name]);
        }
        return;
      }

      var hasAccessor = Boolean(
        descriptor &&
          (typeof descriptor.get === 'function' ||
            typeof descriptor.set === 'function')
      );

      if (hasAccessor) {
        var existingGet = descriptor.get;
        var existingSet = descriptor.set;
        var cachedInput;
        var cachedOutput;
        Object.defineProperty(W, name, {
          configurable: true,
          enumerable: descriptor.enumerable,
          get: function() {
            if (!existingGet) return undefined;
            var value = existingGet.call(this);
            if (value === cachedInput) return cachedOutput;
            cachedInput = value;
            cachedOutput = transform(value);
            return cachedOutput;
          },
          set: function(nextValue) {
            var transformed = transform(nextValue);
            cachedInput = transformed;
            cachedOutput = transformed;
            if (existingSet) existingSet.call(this, transformed);
          }
        });
        return;
      }

      var hasValue = Boolean(descriptor && 'value' in descriptor);
      var currentValue = hasValue ? transform(descriptor.value) : undefined;
      Object.defineProperty(W, name, {
        configurable: true,
        enumerable: descriptor ? descriptor.enumerable : true,
        get: function() {
          return currentValue;
        },
        set: function(nextValue) {
          currentValue = transform(nextValue);
        }
      });
    } catch (error) {
      stats.errors += 1;
    }
  }

  var nativeParse = JSON.parse;
  var nativeStringify = JSON.stringify;
  var downstreamParse = nativeParse;
  var parsing = false;

  function ytParse() {
    stats.parsed += 1;
    if (parsing) return nativeParse.apply(this, arguments);
    parsing = true;
    try {
      var value = downstreamParse.apply(this, arguments);
      return filterParsedResponse(value);
    } finally {
      parsing = false;
    }
  }

  var parseDescriptor = Object.getOwnPropertyDescriptor(JSON, 'parse');
  if (!parseDescriptor || parseDescriptor.configurable) {
    Object.defineProperty(JSON, 'parse', {
      configurable: true,
      enumerable: parseDescriptor ? parseDescriptor.enumerable : false,
      get: function() {
        return ytParse;
      },
      set: function(parser) {
        if (typeof parser === 'function' && parser !== ytParse) {
          downstreamParse = parser;
        }
      }
    });
  } else {
    JSON.parse = ytParse;
  }

  function ytStringify(value) {
    try {
      if (value && typeof value === 'object') {
        var playbackContext = value.playbackContext;
        var contentContext =
          playbackContext && playbackContext.contentPlaybackContext;
        if (contentContext && typeof contentContext === 'object') {
          contentContext.isInlinePlaybackNoAd = true;
        }
      }
    } catch (error) {}
    return nativeStringify.apply(JSON, arguments);
  }

  try {
    JSON.stringify = ytStringify;
  } catch (error) {}

  installWindowProperty('pendingEarlyBrowse', wrapPendingEarlyBrowse);

  var initialNames = [
    'ytInitialData',
    'ytInitialPlayerResponse',
    'ytInitialGuideData',
    'ytInitialWatchNextResponse',
    'ytInitialReelItemWatchResponse'
  ];
  for (var n = 0; n < initialNames.length; n += 1) {
    installWindowProperty(initialNames[n], filterInitialObject);
  }

  W.__ytadblock = {
    version: HOOK_VERSION,
    stats: stats,
    filterParsedResponse: filterParsedResponse,
    stripYouTubeAds: stripYouTubeAds,
    stripAdditionalYouTubeAds: stripAdditionalYouTubeAds,
    stripShortsFromBrowseResponse: stripShortsFromBrowseResponse,
    stripWatchExtras: stripWatchExtras
  };
})(typeof window !== 'undefined' ? window : this);
