// Generated copy of hooks/costs.json for the engine tests (the test kit loads no .json). Fixture 5-costs-mirror pins it equal to the real file.
// Regenerate with: python -c "import json;print(json.dumps(json.load(open('hooks/costs.json',encoding='utf-8')),ensure_ascii=False))"
const COSTS_REAL: any = {
 "DELETE web/jobs/{job_id}": {
  "credits": 0,
  "desc": "Cancel an async web job",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "DELETE web/monitors/{monitor_id}": {
  "credits": 0,
  "desc": "Delete a web monitor",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "DELETE web/sessions/{session_id}": {
  "credits": 0,
  "desc": "Close an interactive web session",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET airbnb/listing": {
  "credits": 1,
  "desc": "Get an Airbnb listing",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET airbnb/listing/availability": {
  "credits": 5,
  "desc": "Get an Airbnb listing's availability calendar",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET airbnb/listing/reviews": {
  "credits": 5,
  "desc": "List the guest reviews of an Airbnb listing",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET airbnb/search": {
  "credits": 1,
  "desc": "Search Airbnb listings for a place",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET aliexpress/categories": {
  "credits": 1,
  "desc": "List AliExpress categories",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET aliexpress/product": {
  "credits": 5,
  "desc": "Get an AliExpress product by id or URL",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET aliexpress/product/shipping": {
  "credits": 5,
  "desc": "Get AliExpress shipping for a product SKU",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET aliexpress/product/similar": {
  "credits": 5,
  "desc": "Get similar AliExpress products",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET aliexpress/promo": {
  "credits": 1,
  "desc": "List AliExpress featured promotions",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET aliexpress/reviews": {
  "credits": 5,
  "desc": "Get AliExpress product reviews",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET aliexpress/search": {
  "credits": 5,
  "desc": "Search AliExpress products",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET aliexpress/search/hot": {
  "credits": 5,
  "desc": "List hot AliExpress products",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET aliexpress/search/promo": {
  "credits": 5,
  "desc": "List AliExpress products in a featured promotion",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET amazon/best-sellers": {
  "credits": 1,
  "desc": "Get Amazon Best Sellers in a category",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET amazon/deals": {
  "credits": 1,
  "desc": "Get current Amazon deals",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET amazon/product": {
  "credits": 5,
  "desc": "Get an Amazon product by ASIN",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET amazon/product-search": {
  "credits": 1,
  "desc": "Search Amazon products by keyword",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET amazon/reviews": {
  "credits": 5,
  "desc": "Get Amazon product reviews",
  "dryRun": true,
  "label": "5-135 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   135
  ]
 },
 "GET amazon/search/suggestions": {
  "credits": 1,
  "desc": "Get Amazon search suggestions",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET amazon/seller": {
  "credits": 1,
  "desc": "Get an Amazon seller profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET amazon/sellers": {
  "credits": 1,
  "desc": "Get Amazon sellers and offers for a product",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET amazon/shop": {
  "credits": 1,
  "desc": "Get Amazon shop page",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET apartments/property": {
  "credits": 1,
  "desc": "Get an Apartments.com building",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET apartments/search": {
  "credits": 1,
  "desc": "Search Apartments.com rentals",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET app_store/app-info": {
  "credits": 5,
  "desc": "Get full Apple App Store app details",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET app_store/app-list": {
  "credits": 5,
  "desc": "Get an Apple App Store chart",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET app_store/app-listings-search": {
  "credits": 10,
  "desc": "Search the Apple App Store listings database (paginated)",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET app_store/app-reviews": {
  "credits": 5,
  "desc": "Get Apple App Store reviews for an app",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits a call at any `depth` up to 500: one call returns every batch of 50 it asks for. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "range": [
   5,
   9
  ]
 },
 "GET app_store/app-search": {
  "credits": 5,
  "desc": "Search Apple App Store apps by keyword",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET app_store/categories": {
  "credits": 1,
  "desc": "List Apple App Store app categories",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET app_store/languages": {
  "credits": 1,
  "desc": "List supported Apple App Store languages",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET app_store/locations": {
  "credits": 1,
  "desc": "List supported Apple App Store storefront locations",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET app_store/search-suggestions": {
  "credits": 1,
  "desc": "Get Apple App Store search suggestions",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET apple_maps/places": {
  "credits": 1,
  "desc": "Get up to 50 Apple Maps places by id",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET apple_maps/search": {
  "credits": 1,
  "desc": "Search Apple Maps places in a map box or around a point",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET apple_music/album": {
  "credits": 1,
  "desc": "Get an Apple Music album",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET apple_music/artist": {
  "credits": 1,
  "desc": "Get an Apple Music artist",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET apple_music/charts": {
  "credits": 1,
  "desc": "Get the Apple Music charts for a country",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET apple_music/search": {
  "credits": 1,
  "desc": "Search Apple Music",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET apple_music/track": {
  "credits": 1,
  "desc": "Get an Apple Music track",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET baidu/search": {
  "credits": 1,
  "desc": "Search the web with Baidu",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bestbuy/product": {
  "credits": 1,
  "desc": "Get a Best Buy product by link",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bing/images": {
  "credits": 1,
  "desc": "Search Bing Images",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bing/rank": {
  "credits": 5,
  "desc": "Check where a domain ranks on Bing, up to 200 deep",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET bing/search": {
  "credits": 1,
  "desc": "Get Bing's first results page for a search",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bing/shopping/product": {
  "credits": 1,
  "desc": "Get a Bing Shopping product and its offers",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bing/shopping/search": {
  "credits": 1,
  "desc": "Search Bing Shopping products",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bing/suggestions": {
  "credits": 1,
  "desc": "Get Bing's search suggestions for a partial query",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bing/videos": {
  "credits": 5,
  "desc": "Search Bing Videos",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET bluesky/post": {
  "credits": 1,
  "desc": "Get a Bluesky post",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bluesky/post/comments": {
  "credits": 1,
  "desc": "List the replies in a Bluesky thread",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bluesky/profile": {
  "credits": 1,
  "desc": "Get a Bluesky profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bluesky/search": {
  "credits": 1,
  "desc": "Search Bluesky posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bluesky/user/followers": {
  "credits": 1,
  "desc": "List a Bluesky user's followers",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET bluesky/user/posts": {
  "credits": 1,
  "desc": "List a Bluesky user's posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET booking/hotel": {
  "credits": 1,
  "desc": "Get a Booking.com property",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET booking/hotel/reviews": {
  "credits": 5,
  "desc": "List the guest reviews of a Booking.com property",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET booking/hotel/rooms": {
  "credits": 1,
  "desc": "List a Booking.com property's rooms and rates for a stay",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET booking/search": {
  "credits": 1,
  "desc": "Search Booking.com properties for a destination and stay",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET content_analysis/categories": {
  "credits": 1,
  "desc": "List the Content Analysis category taxonomy",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET content_analysis/category-trends": {
  "credits": 20,
  "desc": "Category mention volume + sentiment over time",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET content_analysis/filters": {
  "credits": 1,
  "desc": "List the filterable fields for Content Analysis",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET content_analysis/languages": {
  "credits": 1,
  "desc": "List supported Content Analysis languages",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET content_analysis/locations": {
  "credits": 1,
  "desc": "List supported Content Analysis locations",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET content_analysis/phrase-trends": {
  "credits": 20,
  "desc": "Keyword mention volume + sentiment over time",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET content_analysis/rating-distribution": {
  "credits": 20,
  "desc": "Rating histogram for a keyword",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET content_analysis/search": {
  "credits": 20,
  "desc": "Search web citations of a keyword with per-mention sentiment",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET content_analysis/sentiment": {
  "credits": 20,
  "desc": "Sentiment breakdown for a keyword",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET content_analysis/summary": {
  "credits": 20,
  "desc": "Aggregate mention summary for a keyword",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET douyin/comment/replies": {
  "credits": 5,
  "desc": "Get replies to a Douyin comment",
  "dryRun": false,
  "label": "5-250 (metered): 5 credits per reply RETURNED. The call holds `limit x 5` up front - the default limit of 10 holds 50 and the 50 maximum holds 250 - and settles down to the replies actually delivered. Only a comment with a non-zero `engagement.replies` has a thread, so check that on the parent row before spending a call here. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   250
  ]
 },
 "GET douyin/post": {
  "credits": 10,
  "desc": "Get a Douyin video",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET douyin/post/comments": {
  "credits": 1,
  "desc": "Get Douyin video comments",
  "dryRun": false,
  "label": "2-100 (metered): 1 credit per comment RETURNED, with a floor of 2. The call holds `limit x 1` up front - the default limit of 20 holds 20 and the 100 maximum holds 100 - and settles down to the comments actually delivered, so a video with four comments does not cost a twenty-comment request",
  "metered": true,
  "range": [
   2,
   100
  ]
 },
 "GET douyin/profile": {
  "credits": 6,
  "desc": "Get a Douyin creator profile",
  "dryRun": false,
  "label": "6 (override; tier advanced)",
  "metered": false,
  "range": [
   6,
   6
  ]
 },
 "GET douyin/profile/posts": {
  "credits": 5,
  "desc": "List a Douyin creator's videos",
  "dryRun": false,
  "label": "5-125 (metered): 5 credits per row RETURNED. The call holds `limit x 5` up front - the default limit of 10 holds 50 and the 25 maximum holds 125 - and settles down to the videos actually delivered, so a creator with 4 recent videos costs 20 credits however high `limit` was set. `recent_days` and `exclude_pinned` narrow the result set BEFORE billing settles, so they lower the charge as well as the noise",
  "metered": true,
  "range": [
   5,
   125
  ]
 },
 "GET douyin/search": {
  "credits": 5,
  "desc": "Search Douyin videos",
  "dryRun": false,
  "label": "5-125 (metered): 5 credits per row RETURNED. The call holds `limit x 5` up front - the default limit of 10 holds 50 and the 25 maximum holds 125 - and settles down to the rows actually delivered, so a narrow query that returns 3 videos costs 15 credits however high `limit` was set",
  "metered": true,
  "range": [
   5,
   125
  ]
 },
 "GET douyin/search/users": {
  "credits": 5,
  "desc": "Search Douyin creators",
  "dryRun": false,
  "label": "5-125 (metered): 5 credits per creator RETURNED. The call holds `limit x 5` up front - the default limit of 10 holds 50 and the 25 maximum holds 125 - and settles down to the creators actually delivered. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   125
  ]
 },
 "GET douyin/trending": {
  "credits": 25,
  "desc": "Get the Douyin hot-search board",
  "dryRun": false,
  "label": "25 (override; tier advanced)",
  "metered": false,
  "range": [
   25,
   25
  ]
 },
 "GET duckduckgo/images": {
  "credits": 1,
  "desc": "Search DuckDuckGo Images",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET duckduckgo/instant-answer": {
  "credits": 1,
  "desc": "Get DuckDuckGo's instant answer for a topic",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET duckduckgo/news": {
  "credits": 1,
  "desc": "Search DuckDuckGo News",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET duckduckgo/rank": {
  "credits": 5,
  "desc": "Check where a domain ranks on DuckDuckGo, up to 200 deep",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET duckduckgo/search": {
  "credits": 1,
  "desc": "Search DuckDuckGo",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET duckduckgo/suggestions": {
  "credits": 1,
  "desc": "Get DuckDuckGo's search suggestions for a partial query",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET duckduckgo/videos": {
  "credits": 1,
  "desc": "Search DuckDuckGo Videos",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET ebay/product": {
  "credits": 5,
  "desc": "Get an eBay listing by item id",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET ebay/search": {
  "credits": 5,
  "desc": "Search eBay listings",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET economy/consumer-spend": {
  "credits": 1,
  "desc": "Get household spending by country and category",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET economy/government-contracts": {
  "credits": 1,
  "desc": "Search US federal contract awards",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET economy/government-spend": {
  "credits": 1,
  "desc": "Get US federal spending by state, county or country",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET economy/imports": {
  "credits": 20,
  "desc": "Get a US importer's suppliers and shipments",
  "dryRun": false,
  "label": "20 credits per call, whatever the limit. A company with no US import records returns 404 and costs 0 credits, and a cached repeat within 24 hours costs 0 credits.",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET economy/tender": {
  "credits": 1,
  "desc": "Get one World Bank tender with its full text, submission email and subject line",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET economy/tenders": {
  "credits": 1,
  "desc": "Search open World Bank tenders, with the email address and subject line to send a bid to",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET economy/tourism-spend": {
  "credits": 1,
  "desc": "Get travel spending by country and category",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET economy/us-tender": {
  "credits": 1,
  "desc": "Get one SAM.gov tender with its full text, contacts, attachments, submission email and subject line",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET economy/us-tenders": {
  "credits": 1,
  "desc": "Search open US federal tenders on SAM.gov, with the email address and subject line to send a bid to",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET etsy/product": {
  "credits": 5,
  "desc": "Get an Etsy listing by id or URL",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET etsy/product/similar": {
  "credits": 5,
  "desc": "Get listings similar to an Etsy product",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET etsy/search/suggestions": {
  "credits": 5,
  "desc": "Get Etsy search suggestions",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET etsy/shop/products": {
  "credits": 5,
  "desc": "List products in an Etsy shop",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET facebook/adlibrary/ad": {
  "credits": 5,
  "desc": "Get Facebook Ad Library ad details",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET facebook/adlibrary/ad/transcript": {
  "credits": 10,
  "desc": "Get a Facebook Ad Library video ad transcript",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET facebook/adlibrary/advertiser": {
  "credits": 5,
  "desc": "Get a Facebook Ad Library advertiser's profile",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET facebook/adlibrary/company/ads": {
  "credits": 5,
  "desc": "List Facebook Ad Library company ads",
  "dryRun": false,
  "label": "5-35 (metered): 5 credits for the page. include=audience holds 1 credit per ad (30 a page) and keeps only the rows filled from a fresh lookup, so a page is at most 35 credits; rows served from cache are free, ads that never ran in the EU and other unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   35
  ]
 },
 "GET facebook/adlibrary/search/ads": {
  "credits": 5,
  "desc": "Search Facebook Ad Library",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET facebook/adlibrary/search/companies": {
  "credits": 5,
  "desc": "Search Facebook Ad Library companies",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET facebook/event/details": {
  "credits": 1,
  "desc": "Get details for a Facebook event",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/events": {
  "credits": 1,
  "desc": "List Facebook events for a city",
  "dryRun": false,
  "label": "1-13 (metered): 1 credit for the page. include=details holds 1 credit per event (at most 12 a page) and keeps only the rows filled from a fresh lookup, so a page is at most 13 credits; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   13
  ]
 },
 "GET facebook/events/search": {
  "credits": 1,
  "desc": "Search Facebook events by keyword",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/group": {
  "credits": 1,
  "desc": "Get a Facebook group",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/group/events": {
  "credits": 1,
  "desc": "List a Facebook group's upcoming events",
  "dryRun": false,
  "label": "1-9 (metered): 1 credit for the page. include=details holds 1 credit per event (at most 8 a page) and keeps only the rows filled from a fresh lookup, so a page is at most 9 credits; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   9
  ]
 },
 "GET facebook/group/posts": {
  "credits": 1,
  "desc": "List Facebook group posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/marketplace/category": {
  "credits": 1,
  "desc": "Browse a Facebook Marketplace category",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/marketplace/item": {
  "credits": 1,
  "desc": "Get a Facebook Marketplace item",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit for the listing. include=vehicle holds 1 more and keeps it only when the vehicle's make comes back, so a call is 2 credits at most; a listing with no mileage is not looked up, and a failed lookup or one served from cache is refunded to 1.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET facebook/marketplace/location/search": {
  "credits": 1,
  "desc": "Search Facebook Marketplace locations",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/marketplace/search": {
  "credits": 1,
  "desc": "Search Facebook Marketplace listings",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/post": {
  "credits": 1,
  "desc": "Get Facebook post details",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit for the post. include=group holds 1 more and keeps it only when the group's name comes back, so a call with include=group is at most 2 credits; it is refunded when the post is not in a group, when the lookup fails, and when the group was looked up recently and is served from cache.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET facebook/post/comment/replies": {
  "credits": 1,
  "desc": "List replies to a Facebook post comment",
  "dryRun": true,
  "label": "1-55 (metered): 1 credit per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   55
  ]
 },
 "GET facebook/post/comments": {
  "credits": 1,
  "desc": "List Facebook post comments",
  "dryRun": true,
  "label": "1-55 (metered): 1 credit per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   55
  ]
 },
 "GET facebook/post/comments/full": {
  "credits": 1,
  "desc": "List every comment and reply on a Facebook post, at every depth",
  "dryRun": false,
  "label": "3-1350 (metered): 1 credit per 4 rows returned (comments plus replies), rounded up, and at least 3 credits for a call that returns rows. The call holds `ceil(limit / 4)` (at least 3) up front (75 for the default 300 rows, 1,250 for 5,000 as a background job) and refunds down to the rows returned, so a 140-row thread costs 35 credits whatever the limit; a post with no comments, and a call that fails, cost nothing. `include=author_ids` holds 100 more and keeps 1 for each author id found; a call that waits for its answer reaches about 20 authors before its time runs out, a background job up to 100, and the rest is refunded.",
  "metered": true,
  "range": [
   3,
   1350
  ]
 },
 "GET facebook/post/transcript": {
  "credits": 10,
  "desc": "Get Facebook video transcript",
  "dryRun": false,
  "label": "10-64 (metered): 10 credits per transcript. include=segments is metered on the video's length: 10 credits for the first minute, plus 6 per started minute after that (at most 64 for a 10-minute video); 64 is held up front and the difference refunded when the answer arrives. A video that cannot be transcribed costs nothing.",
  "metered": true,
  "range": [
   10,
   64
  ]
 },
 "GET facebook/profile": {
  "credits": 1,
  "desc": "Get Facebook page profile",
  "dryRun": false,
  "label": "1 credit per call. `include=details` costs no extra credit, whether or not the verified flag and the following count come back. `include=contacts` costs no extra credits, whatever the contact lookup answers. A call that fails, or a handle that does not exist, costs nothing.",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/profile/events": {
  "credits": 1,
  "desc": "List a Facebook page's events",
  "dryRun": false,
  "label": "1-9 (metered): 1 credit for the page. include=details holds 1 credit per event (8 a page) and keeps only the rows filled from a fresh lookup, so a page is at most 9 credits; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   9
  ]
 },
 "GET facebook/profile/full": {
  "credits": 5,
  "desc": "Facebook profile, recent posts, and computed analytics in one call.",
  "dryRun": false,
  "label": "5-9 (metered): 5 credits for the profile and one page of posts. Each further page asked with `pages` (up to 5 in all) is 1 credit, the price of the posts endpoint's own page, and the pages not read because `posts` was reached, the feed ended or a page failed are refunded",
  "metered": true,
  "range": [
   5,
   9
  ]
 },
 "GET facebook/profile/photos": {
  "credits": 1,
  "desc": "List Facebook profile photos",
  "dryRun": false,
  "label": "1-9 (metered): 1 credit for the page. include=details holds 1 credit per photo (8 a page) and keeps only the rows filled from a fresh lookup, so a page is at most 9 credits; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   9
  ]
 },
 "GET facebook/profile/posts": {
  "credits": 1,
  "desc": "List Facebook page posts",
  "dryRun": false,
  "label": "1-5 (metered): 1 credit for the page. include=engagement holds 1 credit per row (3 rows a page) and keeps only the rows filled from a fresh lookup, so a page is at most 4 credits; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. include=author holds 1 more credit for the Page's profile and keeps it only when the avatar or the vanity name lands from a fresh lookup (a profile served from cache is free, one that cannot be read is refunded), so include=engagement,author is at most 5 credits. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   5
  ]
 },
 "GET facebook/profile/reels": {
  "credits": 1,
  "desc": "List Facebook profile reels",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/profile/reels/full": {
  "credits": 5,
  "desc": "Facebook profile reels with exact views, likes, comments, and shares merged in, in one call.",
  "dryRun": false,
  "label": "5-25 (metered): 5 credits per page of 10 reels - 1 for the list and 4 for the per-reel enrichment - which is roughly half what running the list-then-post-stats chain yourself costs. With no `limit` that is one page and a flat 5 credits. With `limit` set the endpoint walks `ceil(limit / 10)` pages, up to 5 for the 50 maximum (25 credits), holds that many up front and refunds every page it did not need. A page whose enrichment yields zero coverage refunds the 4-credit premium automatically, leaving the 1-credit list price",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   25
  ]
 },
 "GET facebook/search/groups": {
  "credits": 1,
  "desc": "Search Facebook groups by keyword",
  "dryRun": true,
  "label": "1-15 (metered): 1 credit for the page. include=details holds 1 credit per group (at most 10 a page) and keeps only the groups filled from a fresh lookup, so a page is at most 11 credits; groups served from cache are free, unfilled groups are refunded, and a repeat of the same call within the cache window costs 0. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   15
  ]
 },
 "GET facebook/search/hashtag": {
  "credits": 1,
  "desc": "Search Facebook posts and videos carrying a hashtag",
  "dryRun": false,
  "label": "0-9 (metered): Metered, 0-9 credits: each call reads one page of /v1/facebook/search/videos (1 credit; with `since` or `until`, up to 8, since each video is looked up for its publish date at 1 credit, and a video still undated is left out) and /v1/facebook/search/posts (1 credit), each billed at that endpoint's own price exactly as a direct call is. A page that failed costs nothing, and a page served from cache is free. Any other page is billed at its price, even when none of its rows carried the hashtag, and even when it returned no rows while its search reports more pages; data.legs shows each page's charge and data.excluded what was left out. pagination.next_page_credits is the page price of the searches the next cursor still runs.",
  "metered": true,
  "range": [
   0,
   9
  ]
 },
 "GET facebook/search/mentions": {
  "credits": 1,
  "desc": "Search Facebook posts that mention a page",
  "dryRun": false,
  "label": "0-1 (metered): Metered, 0-1 credits: each call reads one page of /v1/facebook/search/posts (1 credit), each billed at that endpoint's own price exactly as a direct call is. A page that failed costs nothing, and a page served from cache is free. Any other page is billed at its price, even when none of its rows carried the mention, and even when it returned no rows while its search reports more pages; data.legs shows each page's charge and data.excluded what was left out. pagination.next_page_credits is the page price of the searches the next cursor still runs.",
  "metered": true,
  "range": [
   0,
   1
  ]
 },
 "GET facebook/search/pages": {
  "credits": 1,
  "desc": "Search Facebook pages by keyword",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit for the page. include=details holds 1 credit per page (at most 10) and keeps only the rows filled from a fresh lookup, so a page is at most 11 credits; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   11
  ]
 },
 "GET facebook/search/people": {
  "credits": 1,
  "desc": "Search Facebook people by keyword",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET facebook/search/posts": {
  "credits": 1,
  "desc": "Search Facebook posts by keyword",
  "dryRun": true,
  "label": "1-17 (metered): 1 credit per page. `include=country` holds 1 credit per author (at most 8) and keeps 1 for each author whose country it read from a fresh lookup; authors served from that lookup's cache, and pages that declare no country, are free. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   17
  ]
 },
 "GET facebook/search/videos": {
  "credits": 1,
  "desc": "Search Facebook videos by keyword",
  "dryRun": false,
  "label": "1-8 (metered): 1 credit for the page. include=details holds 1 credit per video (7 a page) and keeps only the rows filled from a fresh lookup, so a page is at most 8 credits; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   8
  ]
 },
 "GET finance/fundamentals": {
  "credits": 1,
  "desc": "Get quarterly or annual fundamentals for a public company",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET finance/history": {
  "credits": 1,
  "desc": "Get daily price history for an instrument",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET finance/markets": {
  "credits": 1,
  "desc": "Get a markets overview (indices + movers)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET finance/news": {
  "credits": 1,
  "desc": "Get recent news for a financial instrument",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET finance/options": {
  "credits": 5,
  "desc": "Get an options chain for an instrument",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET finance/quote": {
  "credits": 5,
  "desc": "Get a financial instrument quote",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET finance/statements": {
  "credits": 5,
  "desc": "Get financial statements for a company",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET finance/ticker-search": {
  "credits": 1,
  "desc": "Search financial instruments by name",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET g2/categories": {
  "credits": 1,
  "desc": "List every G2 category URL",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET g2/category": {
  "credits": 5,
  "desc": "List products in a G2 category",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET g2/product": {
  "credits": 5,
  "desc": "Get a G2 product by slug or URL",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET g2/product-index": {
  "credits": 5,
  "desc": "List G2 product URLs",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET g2/reviews": {
  "credits": 5,
  "desc": "Get G2 reviews for a product",
  "dryRun": true,
  "label": "5-54 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   54
  ]
 },
 "GET g2/seller": {
  "credits": 5,
  "desc": "Get a G2 seller (vendor) profile",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET g2/seller/products": {
  "credits": 5,
  "desc": "List products for a G2 seller",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gab/post": {
  "credits": 1,
  "desc": "Get a Gab post",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET gab/post/comments": {
  "credits": 1,
  "desc": "List the comments on a Gab post",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET gab/profile": {
  "credits": 1,
  "desc": "Get a Gab profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET gab/search/posts": {
  "credits": 1,
  "desc": "Search Gab posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET gab/user/posts": {
  "credits": 1,
  "desc": "List a Gab user's posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/issue": {
  "credits": 1,
  "desc": "Get a single issue or pull request",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/issue/comments": {
  "credits": 1,
  "desc": "Get comments on an issue or pull request",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/profile": {
  "credits": 1,
  "desc": "Get a GitHub user profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/profile/repos": {
  "credits": 1,
  "desc": "List a GitHub user's repositories",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/repo": {
  "credits": 1,
  "desc": "Get a GitHub repository",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/repo/dossier": {
  "credits": 5,
  "desc": "Full project dossier for a repository",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET github/repo/issues": {
  "credits": 1,
  "desc": "List a repository's issues (and PRs)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/repo/readme": {
  "credits": 1,
  "desc": "Get a repository's README",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/repo/releases": {
  "credits": 1,
  "desc": "List a repository's releases",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/repo/star-history": {
  "credits": 1,
  "desc": "Get a repository's star history by week",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/repo/top-issues": {
  "credits": 5,
  "desc": "Top feature request and top complaint for a repository",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET github/search": {
  "credits": 1,
  "desc": "Search GitHub issues and pull requests",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/search/repos": {
  "credits": 1,
  "desc": "Search GitHub repositories",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET github/user/profile-velocity": {
  "credits": 10,
  "desc": "User contribution velocity dossier",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET goodreads/author": {
  "credits": 1,
  "desc": "Get a Goodreads author",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET goodreads/author/books": {
  "credits": 1,
  "desc": "List a Goodreads author's books",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET goodreads/book": {
  "credits": 1,
  "desc": "Get a Goodreads book",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET goodreads/book/editions": {
  "credits": 1,
  "desc": "List every edition of a Goodreads book",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET goodreads/book/reviews": {
  "credits": 5,
  "desc": "List the reader reviews of a Goodreads book",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET goodreads/lists": {
  "credits": 1,
  "desc": "Read a Goodreads Listopia list, or the lists for a tag",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET goodreads/quotes": {
  "credits": 1,
  "desc": "List Goodreads quotes",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET goodreads/review/comments": {
  "credits": 1,
  "desc": "List the comments under a Goodreads review",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET goodreads/search": {
  "credits": 1,
  "desc": "Search Goodreads books",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET goodreads/series": {
  "credits": 1,
  "desc": "Get a Goodreads series in reading order",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/ad": {
  "credits": 5,
  "desc": "Get Google ad details",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google/adlibrary/advertiser": {
  "credits": 5,
  "desc": "Get a Google advertiser's verified identity",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google/adlibrary/advertisers/search": {
  "credits": 5,
  "desc": "Search Google Ad Library advertisers",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google/ai-overview": {
  "credits": 1,
  "desc": "Get Google's AI Overview for a query",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/autocomplete": {
  "credits": 1,
  "desc": "Get Google's search suggestions for a partial query",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/business/contributor-reviews": {
  "credits": 1,
  "desc": "Get every Google Maps review one reviewer has written",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET google/business/extended-reviews": {
  "credits": 5,
  "desc": "Get Google extended (multi-source) reviews",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET google/business/info": {
  "credits": 1,
  "desc": "Get a Google Business Profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/business/menu": {
  "credits": 1,
  "desc": "Get a Google Maps place's menu, one row per dish",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/business/photos": {
  "credits": 1,
  "desc": "List a Google Maps place's photos and videos",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/business/popular-times": {
  "credits": 1,
  "desc": "Get how busy a Google Maps place is, now and by hour",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/business/questions": {
  "credits": 5,
  "desc": "Get Google Business Profile questions & answers",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google/business/reviews": {
  "credits": 5,
  "desc": "Get Google Maps reviews for a place",
  "dryRun": true,
  "label": "5-54 (metered): 5 credits per started 100 reviews returned (5 for up to 100, 50 for 1,000). The hold is set by `depth` and refunded down to the reviews that came back, so a place with 37 reviews costs 5 at any depth. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "range": [
   5,
   54
  ]
 },
 "GET google/business/search": {
  "credits": 5,
  "desc": "Search Google Maps businesses",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google/business/updates": {
  "credits": 1,
  "desc": "Get Google Business Profile posts (updates)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/company/ads": {
  "credits": 5,
  "desc": "List Google ads by company",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google/hotels/info": {
  "credits": 5,
  "desc": "Get Google hotel detail",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google/hotels/search": {
  "credits": 1,
  "desc": "Search Google hotels",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/images": {
  "credits": 1,
  "desc": "Search Google Images",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/keyword-volume": {
  "credits": 16,
  "desc": "Get Google keyword search volume by country",
  "dryRun": false,
  "label": "16 (override; tier premium)",
  "metered": false,
  "range": [
   16,
   16
  ]
 },
 "GET google/patents": {
  "credits": 1,
  "desc": "Search Google Patents",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google/search": {
  "credits": 1,
  "desc": "Google web search",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_news/search": {
  "credits": 1,
  "desc": "Search Google News",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_play/app-info": {
  "credits": 5,
  "desc": "Get full Google Play app details",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google_play/app-list": {
  "credits": 5,
  "desc": "Get a Google Play store chart",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google_play/app-listings-search": {
  "credits": 10,
  "desc": "Search the Google Play listings database (paginated)",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET google_play/app-reviews": {
  "credits": 5,
  "desc": "Get Google Play reviews for an app",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits a call at any `depth` up to 600: one call returns every batch of 150 it asks for, so 600 reviews cost 5, not 20. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "range": [
   5,
   9
  ]
 },
 "GET google_play/app-search": {
  "credits": 5,
  "desc": "Search Google Play apps by keyword",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google_play/books/search": {
  "credits": 1,
  "desc": "Search Google Play books and audiobooks",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_play/categories": {
  "credits": 1,
  "desc": "List Google Play app categories",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_play/languages": {
  "credits": 1,
  "desc": "List supported Google Play languages",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_play/locations": {
  "credits": 1,
  "desc": "List supported Google Play storefront locations",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_play/movies/search": {
  "credits": 1,
  "desc": "Search Google Play films, shows and episodes",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_play/search-suggestions": {
  "credits": 1,
  "desc": "Get Google Play search suggestions",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_shopping/price-history": {
  "credits": 1,
  "desc": "Get Google Shopping price history for a product",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_shopping/product": {
  "credits": 1,
  "desc": "Get Google Shopping product detail",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_shopping/product-search": {
  "credits": 5,
  "desc": "Search Google Shopping products",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google_shopping/reviews": {
  "credits": 1,
  "desc": "Get Google Shopping product reviews",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET google_shopping/sellers": {
  "credits": 1,
  "desc": "Get Google Shopping sellers for a product",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET google_trends/explore": {
  "credits": 5,
  "desc": "Get Google Trends interest over time",
  "dryRun": false,
  "label": "5-50 (metered): 5 credits per place that returns data: 5 for one `location`, up to 50 for 10 comma-separated places, held up front and refunded down. A place with no data is free.",
  "metered": true,
  "range": [
   5,
   50
  ]
 },
 "GET google_trends/regions": {
  "credits": 5,
  "desc": "Get Google Trends interest by region",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google_trends/rising": {
  "credits": 5,
  "desc": "Get related + rising Google Trends queries",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET google_trends/trending": {
  "credits": 5,
  "desc": "Get Google Trends Trending Now for a location",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gumtree/categories": {
  "credits": 1,
  "desc": "Get the Gumtree category tree",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET gumtree/filters": {
  "credits": 1,
  "desc": "Get Gumtree filters for a category",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET gumtree/locations": {
  "credits": 5,
  "desc": "Autocomplete Gumtree locations",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gumtree/locations/nearest": {
  "credits": 5,
  "desc": "Find the nearest Gumtree location",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gumtree/product": {
  "credits": 5,
  "desc": "Get a Gumtree listing by ad id or URL",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gumtree/product/similar": {
  "credits": 5,
  "desc": "Get listings similar to a Gumtree ad",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gumtree/search": {
  "credits": 5,
  "desc": "Search Gumtree UK listings",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gumtree/search/suggestions": {
  "credits": 5,
  "desc": "Get Gumtree search suggestions",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gumtree/seller": {
  "credits": 5,
  "desc": "Get a Gumtree seller profile",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gumtree/seller/listings": {
  "credits": 5,
  "desc": "List a Gumtree seller's active ads",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET gumtree/trending": {
  "credits": 1,
  "desc": "Get trending Gumtree searches",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET hackernews/profile": {
  "credits": 1,
  "desc": "Get a Hacker News user profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET hackernews/search": {
  "credits": 1,
  "desc": "Search Hacker News",
  "dryRun": true,
  "label": "1-9 (metered): 1 credit per page. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   9
  ]
 },
 "GET hackernews/stories": {
  "credits": 1,
  "desc": "Get a Hacker News front-page feed",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET hackernews/story": {
  "credits": 1,
  "desc": "Get a Hacker News story",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET hackernews/story/comments": {
  "credits": 1,
  "desc": "Get comments on a Hacker News story",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET hm/categories": {
  "credits": 1,
  "desc": "Get the H&M category tree",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET hm/countries": {
  "credits": 1,
  "desc": "List H&M countries and languages",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET hm/product/suppliers": {
  "credits": 5,
  "desc": "Get H&M suppliers and factories for a product",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET hm/search": {
  "credits": 5,
  "desc": "Search H&M products by keyword",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET hm/search/suggestions": {
  "credits": 5,
  "desc": "Get H&M search suggestions",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET hm/stores": {
  "credits": 5,
  "desc": "List H&M stores in a country",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET home_depot/product": {
  "credits": 5,
  "desc": "Get a Home Depot product by item id or URL",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET home_depot/reviews": {
  "credits": 5,
  "desc": "Get Home Depot product reviews",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET home_depot/search": {
  "credits": 5,
  "desc": "Search Home Depot products by keyword",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET home_depot/stores": {
  "credits": 1,
  "desc": "Find Home Depot stores near a ZIP code",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET homes/property": {
  "credits": 1,
  "desc": "Get a Homes.com home",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET idealo/product": {
  "credits": 1,
  "desc": "Get an idealo Italy product with its shop offers",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET idealo/search": {
  "credits": 1,
  "desc": "Search idealo Italy price comparisons",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET ikea/search": {
  "credits": 1,
  "desc": "Search IKEA products",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/audio/reels": {
  "credits": 1,
  "desc": "List Instagram reels using an audio track",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/basic-profile": {
  "credits": 1,
  "desc": "Get Instagram basic profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/comment": {
  "credits": 5,
  "desc": "Look up one Instagram comment by URL or id",
  "dryRun": false,
  "label": "5-15 (metered): 5 credits for a standard lookup, 15 with `deep_scan=true`, which keeps paging the thread when the comment is not in the first pages. Reach for deep_scan only after a standard lookup comes back not-found",
  "metered": true,
  "range": [
   5,
   15
  ]
 },
 "GET instagram/comment/likers": {
  "credits": 1,
  "desc": "List the accounts that liked an Instagram comment",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/engagement": {
  "credits": 5,
  "desc": "Get Instagram engagement statistics",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/followers": {
  "credits": 5,
  "desc": "List Instagram followers",
  "dryRun": false,
  "label": "5-10 (metered): 5 credits a page. Up to three reads are merged into one page, typically about 50 accounts, and a page can carry fewer. With `coverage=full`, up to 10 credits a page, settled down to 5 when the plain walk covered the whole page. A page that fails is refunded. With `query`, 5 credits for its one window, and nothing when no account matches. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   10
  ]
 },
 "GET instagram/following": {
  "credits": 5,
  "desc": "List Instagram following",
  "dryRun": false,
  "label": "5-10 (metered): 5 credits a page of about 200 accounts, and a page can carry fewer (50 to 75 when Instagram's shorter view is the only answer). With `coverage=full`, up to 10 credits a page, settled down to 5 when the plain walk covered the whole page. A page that fails is refunded. With `query`, 5 credits for its one window, and nothing when no account matches. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   10
  ]
 },
 "GET instagram/hashtag": {
  "credits": 1,
  "desc": "Get an Instagram hashtag's size: its exact media count",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/highlight/detail": {
  "credits": 1,
  "desc": "Get Instagram highlight detail",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/highlights": {
  "credits": 1,
  "desc": "List Instagram story highlights",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/location": {
  "credits": 1,
  "desc": "Get an Instagram location's profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/location/posts": {
  "credits": 5,
  "desc": "List recent posts at an Instagram location",
  "dryRun": false,
  "label": "5-68 (metered): 5 credits per page. `include=country` holds 63 more credits a page and keeps 1 per creator whose declared country came back, refunding a creator who publishes none or cannot be found, so a page with it costs 5 to 68. A page that fails is refunded in full and looks no creator up. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   68
  ]
 },
 "GET instagram/media/screen-text": {
  "credits": 5,
  "desc": "Get Instagram post on-screen text",
  "dryRun": false,
  "label": "5-10 (metered): 5 credits a call, the same for a photo, a reel's cover or a carousel page of 10 slides. 10 credits with `frames=all` on a reel; when the post has no video to read, or the video cannot be read and the cover is read instead, the call costs 5 and the response says so in `warnings`. Refunded when the post cannot be found, when nothing on it could be read, or when a parameter does not fit the post (a `slide_offset` past the last slide, a reel over 180 seconds with `frames=all`).",
  "metered": true,
  "range": [
   5,
   10
  ]
 },
 "GET instagram/media/transcript": {
  "credits": 10,
  "desc": "Get Instagram media transcript",
  "dryRun": false,
  "label": "10-59 (metered): 10 credits per transcript. include=segments is metered on the video's length: 10 credits up to 2 minutes, plus 4 per started minute after that (at most 42 for a 10-minute video); 42 is held up front and the difference refunded when the answer arrives. include=description adds 17 credits (27 in all on its own, at most 59 with segments), refunded when no description comes back. A video that cannot be transcribed costs nothing.",
  "metered": true,
  "range": [
   10,
   59
  ]
 },
 "GET instagram/music/trending": {
  "credits": 5,
  "desc": "List trending Instagram music",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/post": {
  "credits": 1,
  "desc": "Get Instagram post details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/post/comment/replies": {
  "credits": 1,
  "desc": "List replies under an Instagram comment",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET instagram/post/comments": {
  "credits": 5,
  "desc": "List Instagram post comments",
  "dryRun": true,
  "label": "5-19 (metered): 5 credits per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   19
  ]
 },
 "GET instagram/post/likers": {
  "credits": 5,
  "desc": "List Instagram post likers",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/post/stats": {
  "credits": 5,
  "desc": "Get Instagram post stats including the share count",
  "dryRun": false,
  "label": "5-9 (metered): 5 credits for the post. include=saves holds 4 more and keeps them only when it fills a save count the plain call lacked, refunding them otherwise, so a hydrated call is at most 9 credits; on a reel whose save count the plain call already carries, and on any photo or carousel, it settles at 5. Post lookups are cached for 10 minutes.",
  "metered": true,
  "range": [
   5,
   9
  ]
 },
 "GET instagram/profile": {
  "credits": 1,
  "desc": "Get Instagram user profile",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit per call. `include=posts` adds 1 credit when the posts land, so profile plus posts is 2 credits; held up front and refunded when no posts came back. `include=contacts` costs no extra credits, whatever the contact lookup answers. A call that fails, or a handle that does not exist, costs nothing.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET instagram/profile/about": {
  "credits": 1,
  "desc": "Get Instagram account transparency details",
  "dryRun": false,
  "label": "1 credit per call, with or without `include=verified_at`. `include=contacts` costs no extra credits, whatever the contact lookup answers. A call that fails, a handle that does not exist and a refused parameter cost nothing.",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/profile/country": {
  "credits": 1,
  "desc": "Get the country an Instagram account declares, by user id",
  "dryRun": false,
  "label": "1 credit per call. A refused username or a missing `user_id` costs nothing.",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/profile/full": {
  "credits": 5,
  "desc": "Instagram profile, recent posts, and computed analytics in one call.",
  "dryRun": false,
  "label": "5-9 (metered): 5 credits for the profile and one page of posts. Each further page asked with `pages` (up to 5 in all) is 1 credit, the price of the posts endpoint's own page, and the pages not read because `posts` was reached, the feed ended or a page failed are refunded",
  "metered": true,
  "range": [
   5,
   9
  ]
 },
 "GET instagram/profile/posts": {
  "credits": 1,
  "desc": "List Instagram user posts",
  "dryRun": true,
  "label": "1-41 (metered): 1 credit per page. include=audio holds 1 more per row, up to 12, and keeps it only for each video whose sound came back from the lookup, refunding the rest and every video whose row already carried its sound, so a page costs at most 13 credits and a page with no videos costs 1. include=tags holds 1 more per row, up to 12, and keeps it only for each post whose tagged accounts came back from the lookup, refunding the rest and every post whose row already carried its list; with both tokens a page costs at most 25 credits. include=counts holds 1 more per row, up to 12, and keeps it only for each post whose share count came back, refunding the rest and every post a page already carried the counts for. exclude_pinned and recent_days do not change the price of a page. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   41
  ]
 },
 "GET instagram/profile/posts/full": {
  "credits": 5,
  "desc": "Instagram posts with views, likes, comments, and per-post share counts where available, in one call.",
  "dryRun": false,
  "label": "5-25 (metered): 5 credits per upstream page of about 12 posts. With no `limit` that is one page and a flat 5 credits. With `limit` set the composite walks `ceil(limit / 12)` pages - 3 for limit=30, 5 for the 50 maximum, so 25 credits at the top - holds that many up front and refunds every page it did not need. One partial refund sits inside the per-page price: a shares leg that fails outright refunds 4 of the 5 credits for that page, leaving the 1-credit list price. A shares leg that succeeds with low coverage is still the full 5, because the second source was queried either way. A `user_id` call is priced exactly like a `handle` call",
  "metered": true,
  "range": [
   5,
   25
  ]
 },
 "GET instagram/profile/reels": {
  "credits": 1,
  "desc": "List Instagram user reels",
  "dryRun": true,
  "label": "1-18 (metered): 1 credit per page. include=stats adds 1 credit a page. include=audio holds 1 more per row, up to 12, and keeps it only for each video whose sound came back, refunding the rest; with include=stats every reel already carries its sound, so the audio join costs nothing more. A page costs at most 14 credits. exclude_pinned and recent_days do not change the price of a page. sort=most_viewed costs the same 1 credit a page. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   18
  ]
 },
 "GET instagram/profile/reels/full": {
  "credits": 5,
  "desc": "Instagram reels with views, likes, comments, and per-reel share counts where available, in one call.",
  "dryRun": false,
  "label": "5-25 (metered): 5 credits per upstream page of about 12 reels. With no `limit` that is one page and a flat 5 credits. With `limit` set the composite walks `ceil(limit / 12)` pages - 3 for limit=30, 5 for the 50 maximum, so 25 credits at the top - holds that many up front and refunds every page it did not need. One partial refund sits inside the per-page price: a shares leg that fails outright refunds 4 of the 5 credits for that page, leaving the 1-credit list price. A shares leg that succeeds with low coverage is still the full 5, because the second source was queried either way. A `user_id` call is priced exactly like a `handle` call",
  "metered": true,
  "range": [
   5,
   25
  ]
 },
 "GET instagram/profile/reposts": {
  "credits": 1,
  "desc": "List the posts an Instagram account reposted",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/reels/trending": {
  "credits": 5,
  "desc": "Get trending Instagram reels",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/search": {
  "credits": 1,
  "desc": "Search Instagram accounts, hashtags, and places",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/search/hashtag": {
  "credits": 1,
  "desc": "Feed of a known hashtag, 1 credit a page, every ranking paginates (for keyword or topic discovery use instagram/search/reels)",
  "dryRun": false,
  "label": "1-61 (metered): 1 credit per page, on every `type`. `max_items` and `max_pages` walk more pages in one call at 1 credit each, and `max_credits` caps the total. A page Instagram returns empty is not charged. `include=country` holds 30 more credits a page and keeps 1 per creator whose declared country came back, refunding a creator who publishes none or cannot be found, so a page with it costs 1 to 31. `include=engagement` holds 30 more credits a page and keeps 1 per reel whose view count was filled from a fresh lookup, refunding photos, carousels, reels served from cache, reels that came back without a view count and reels that could not be filled, so a page with it also costs 1 to 31. With both tokens the two holds add up, and a page costs 1 to 61. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   61
  ]
 },
 "GET instagram/search/hashtags": {
  "credits": 1,
  "desc": "Search Instagram hashtags by word, with each tag's exact post count",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/search/location": {
  "credits": 5,
  "desc": "Search Instagram locations",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/search/mentions": {
  "credits": 1,
  "desc": "Search Instagram posts that tag or mention an account",
  "dryRun": false,
  "label": "0-6 (metered): Metered, 0-6 credits: each call reads one page of /v1/instagram/tagged (5 credits) and /v1/instagram/search/reels (1 credit), each billed at that endpoint's own price exactly as a direct call is. A page that failed costs nothing, and a page served from cache is free. Any other page is billed at its price, even when none of its rows carried the mention, and even when it returned no rows while its search reports more pages; data.legs shows each page's charge and data.excluded what was left out. pagination.next_page_credits is the page price of the searches the next cursor still runs.",
  "metered": true,
  "range": [
   0,
   6
  ]
 },
 "GET instagram/search/music": {
  "credits": 5,
  "desc": "Search Instagram music",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/search/popular": {
  "credits": 1,
  "desc": "Search popular Instagram posts",
  "dryRun": false,
  "label": "1-13 (metered): 1 credit for the page. include=engagement holds 1 credit per row, at most 12 (or `limit`), and keeps 1 credit a reel whose share count was filled, so a full page is at most 13 credits; saves and the repost count, filled where available, are never charged; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. Search pages are cached for 2 minutes and the per-post lookups for 10 minutes. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   13
  ]
 },
 "GET instagram/search/profiles": {
  "credits": 1,
  "desc": "Search Instagram profiles by keyword",
  "dryRun": false,
  "label": "1-37 (metered): 1 credit for the search page. With `include=profile` (or `min_followers` / `max_followers`), 1 plus 1 credit per row whose follower count landed, held at the top 8 (9) unless you send `limit` (12 holds 13). With `include=about` (or `country`), 1 plus 2 credits per row filled, held at the top 8 (17). Both add up. Every looked-up row is billed whether a filter keeps it or not, and rows a lookup could not fill are refunded. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   37
  ]
 },
 "GET instagram/search/reels": {
  "credits": 1,
  "desc": "Search Instagram posts by keyword or topic: reels about a brand, phrase or subject, with view counts (1 credit a page)",
  "dryRun": true,
  "label": "1-129 (metered): 1 credit per page on a plain call or with `region`; `include=creator` or `country` makes it up to 61 (1 plus 2 per creator looked up). `include=engagement` adds 1 credit per reel whose view count it filled, at most 30 a page: it looks up only reels with no view count (on a `date_posted` search, every reel), refunds a reel it could not fill, and costs nothing on a page whose reels already carry their view counts. With `include=creator` too a page holds up to 91 and refunds down. `include=counts` adds 1 credit per reel whose counts it filled, at most 30 a page, refunded for a reel it could not fill and free for a reel looked up recently; with `include=engagement` too each reel is looked up once. `region` costs nothing extra. `include=country` makes it up to 31: 1 extra credit per creator whose declared country came back, refunded for a creator who publishes none or cannot be found. `include=creator` adds 2 credits per creator looked up: it holds 60 extra credits for a full page of 30 and refunds every creator it did not look up or could not find. Two reels by one creator are one lookup, a creator looked up in the last 15 minutes is free, and on a `max_pages` walk each creator is looked up and billed once. `country` runs the same creator lookup, because it needs each creator's declared country, at the same price, charged for every creator looked up, kept or not; `data.hydration.implied_by` says so on the response. `include=creator,country` is priced as `include=creator` alone, because the creator card already carries the country. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   129
  ]
 },
 "GET instagram/similar": {
  "credits": 5,
  "desc": "List similar Instagram accounts",
  "dryRun": false,
  "label": "5-85 (metered): 5 credits for the list. include=profile holds 1 credit per row and keeps only the rows filled from a fresh lookup; the hydrated list is its top 20 accounts by default (at most 25 credits) and `limit=80` buys the full roster (at most 85). Rows served from cache are free, unfilled rows are refunded, and a repeat within the cache window costs 0. The list and the per-account lookups are cached for 15 minutes.",
  "metered": true,
  "range": [
   5,
   85
  ]
 },
 "GET instagram/stories": {
  "credits": 5,
  "desc": "List an Instagram user's active stories",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/story/download": {
  "credits": 5,
  "desc": "Download a single Instagram story",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/tagged": {
  "credits": 5,
  "desc": "List posts an Instagram user is tagged in",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/trending/searches": {
  "credits": 5,
  "desc": "List Instagram's trending searches",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET instagram/user/embed": {
  "credits": 1,
  "desc": "Get Instagram user embed HTML",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET instagram/username-suggestions": {
  "credits": 5,
  "desc": "Get Instagram username suggestions",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET jobs/ashby/search": {
  "credits": 1,
  "desc": "List a company's open jobs on Ashby",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/bing": {
  "credits": 5,
  "desc": "Get a Bing job listing by id",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET jobs/bing/search": {
  "credits": 10,
  "desc": "Search Bing job listings",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET jobs/google/search": {
  "credits": 1,
  "desc": "Search Google Jobs listings",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/greenhouse": {
  "credits": 1,
  "desc": "Get one Greenhouse job with its description",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/greenhouse/search": {
  "credits": 1,
  "desc": "List a company's open jobs on Greenhouse",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/indeed": {
  "credits": 5,
  "desc": "Get an Indeed job listing by id",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET jobs/indeed/search": {
  "credits": 10,
  "desc": "Search Indeed job listings",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET jobs/levels/search": {
  "credits": 1,
  "desc": "Search Levels.fyi jobs with pay",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/lever/search": {
  "credits": 1,
  "desc": "List a company's open jobs on Lever",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/linkedin": {
  "credits": 5,
  "desc": "Get a LinkedIn job listing by id",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET jobs/linkedin/organizations": {
  "credits": 1,
  "desc": "Resolve LinkedIn organization ids",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/linkedin/search": {
  "credits": 10,
  "desc": "Search LinkedIn job listings",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET jobs/salary": {
  "credits": 1,
  "desc": "Get salary ranges for a job title and country",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/salary/titles": {
  "credits": 1,
  "desc": "Suggest job titles for a salary lookup",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/workday/search": {
  "credits": 1,
  "desc": "Search a company's Workday careers site",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET jobs/xing": {
  "credits": 5,
  "desc": "Get a Xing job listing by id",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET jobs/xing/search": {
  "credits": 10,
  "desc": "Search Xing job listings",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET kick/clip": {
  "credits": 1,
  "desc": "Get Kick clip details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET klarna/categories": {
  "credits": 1,
  "desc": "List Klarna root categories",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET klarna/categories/children": {
  "credits": 1,
  "desc": "Get Klarna sub-categories",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET klarna/category": {
  "credits": 5,
  "desc": "Browse Klarna products in a category",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET klarna/category/filters": {
  "credits": 1,
  "desc": "Get Klarna filters for a category",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET klarna/category/guide": {
  "credits": 1,
  "desc": "Get Klarna buying-guide content for a category",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET klarna/category/keywords": {
  "credits": 1,
  "desc": "Get popular Klarna search keywords for a category",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET klarna/product": {
  "credits": 5,
  "desc": "Get a Klarna product by id or URL",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET klarna/product/compare": {
  "credits": 5,
  "desc": "Compare two Klarna products",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET klarna/product/offers": {
  "credits": 5,
  "desc": "List merchant offers for a Klarna product",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET klarna/product/price-history": {
  "credits": 5,
  "desc": "Get Klarna price history for a product",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET klarna/reviews": {
  "credits": 5,
  "desc": "Get Klarna user reviews for a product",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET klarna/reviews/overview": {
  "credits": 5,
  "desc": "Get Klarna review totals and score distributions",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET klarna/reviews/pro": {
  "credits": 5,
  "desc": "Get Klarna professional reviews for a product",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET klarna/search": {
  "credits": 5,
  "desc": "Search Klarna products by keyword",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET klarna/search/suggestions": {
  "credits": 1,
  "desc": "Get Klarna search suggestions",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET klarna/store/filters": {
  "credits": 1,
  "desc": "Get Klarna filters for a store page",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET klarna/store/products": {
  "credits": 5,
  "desc": "List products from a Klarna store",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET klarna/stores": {
  "credits": 1,
  "desc": "List Klarna shopping stores",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET kohls/categories": {
  "credits": 1,
  "desc": "Get the Kohl's category tree",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET kohls/questions": {
  "credits": 5,
  "desc": "Get Kohl's product questions and answers",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET kohls/reviews": {
  "credits": 5,
  "desc": "Get Kohl's product reviews",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET kohls/search": {
  "credits": 5,
  "desc": "Search Kohl's products by keyword",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET kohls/stores": {
  "credits": 5,
  "desc": "Find Kohl's stores near a coordinate",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET komi/page": {
  "credits": 1,
  "desc": "Get Komi page",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET kroger/search": {
  "credits": 1,
  "desc": "Search Kroger products",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET kwai/post": {
  "credits": 1,
  "desc": "Get a Kwai post",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET kwai/profile": {
  "credits": 1,
  "desc": "Get a Kwai user profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET kwai/user/posts": {
  "credits": 1,
  "desc": "List a Kwai user's posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET linkbio/page": {
  "credits": 1,
  "desc": "Get Linkbio page",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET linkedin/ad": {
  "credits": 5,
  "desc": "Get LinkedIn ad details",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/ads/search": {
  "credits": 5,
  "desc": "Search LinkedIn ads",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/article": {
  "credits": 5,
  "desc": "Get a LinkedIn Pulse article",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/article/comments": {
  "credits": 5,
  "desc": "List comments on a LinkedIn Pulse article",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/article/reactions": {
  "credits": 5,
  "desc": "List reactors on a LinkedIn Pulse article",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/company": {
  "credits": 5,
  "desc": "Get LinkedIn company page with its full About tab",
  "dryRun": false,
  "label": "5-8 (metered): 5 credits for the company page. include=related is free. include=about holds 3 more and keeps them only when it fills the company type or tagline the plain call lacked, refunding them otherwise, so a call with include=about is at most 8 credits; when the plain answer already carries the company type, no lookup runs and it settles at 5. Company lookups are cached.",
  "metered": true,
  "range": [
   5,
   8
  ]
 },
 "GET linkedin/company/affiliated-pages": {
  "credits": 5,
  "desc": "List a company's affiliated/showcase pages",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/company/also-viewed": {
  "credits": 5,
  "desc": "List company pages people also viewed",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/company/bulk": {
  "credits": 5,
  "desc": "Get up to 25 LinkedIn company pages in one call",
  "dryRun": false,
  "label": "5-125 (metered): 5 credits for each company returned, the same rate as /v1/linkedin/company. The call holds 5 credits for each distinct company you send and refunds the ones that are not found; a call where every company has no page is a 404 at no charge, and one where none could be fetched just now is a 503 at no charge.",
  "metered": true,
  "range": [
   5,
   125
  ]
 },
 "GET linkedin/company/by-domain": {
  "credits": 5,
  "desc": "Look up a LinkedIn company page from its website domain",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/company/employees-count": {
  "credits": 5,
  "desc": "Get a company's employee count, optionally by location",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/company/insights": {
  "credits": 5,
  "desc": "Get aggregate insights about a company's members",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/company/job-count": {
  "credits": 5,
  "desc": "Get a company's open job count",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/company/jobs": {
  "credits": 10,
  "desc": "List a company's job postings",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET linkedin/company/people": {
  "credits": 10,
  "desc": "List people at a LinkedIn company",
  "dryRun": false,
  "label": "10-50 (metered): 10 credits for the list. include=profile holds 4 credits per row and keeps only the rows filled from a fresh lookup: at most 50 for the 10-row page, or 10 + 4 x limit when you pass `limit`. Rows served from cache are free, unfilled rows are refunded, and a repeat of a fully joined page within the list's cache window costs 0. The list is cached for 15 minutes and each profile lookup for 15 minutes. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   10,
   50
  ]
 },
 "GET linkedin/company/posts": {
  "credits": 5,
  "desc": "List LinkedIn company posts",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/group": {
  "credits": 5,
  "desc": "Get LinkedIn group details",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/group/posts": {
  "credits": 5,
  "desc": "List posts in a LinkedIn group",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/job": {
  "credits": 5,
  "desc": "Get LinkedIn job details",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/job/hiring-team": {
  "credits": 5,
  "desc": "List the hiring team on a LinkedIn job",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/post": {
  "credits": 5,
  "desc": "Get LinkedIn post details",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/post/comments": {
  "credits": 5,
  "desc": "Get LinkedIn post comments",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/post/comments/replies": {
  "credits": 5,
  "desc": "List replies to a LinkedIn comment",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/post/reactions": {
  "credits": 10,
  "desc": "List reactors on a LinkedIn post",
  "dryRun": false,
  "label": "10-50 (metered): 10 credits for the list. include=profile holds 4 credits per row and keeps only the rows filled from a fresh lookup: at most 50 for the 10-row page, or 10 + 4 x limit when you pass `limit`. Rows served from cache are free, unfilled rows are refunded, and a repeat of a fully joined page within the list's cache window costs 0. The list is cached for 5 minutes and each profile lookup for 15 minutes. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   10,
   50
  ]
 },
 "GET linkedin/post/reposters": {
  "credits": 5,
  "desc": "List the members who reshared a LinkedIn post",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/post/reposts": {
  "credits": 5,
  "desc": "List reposts of a LinkedIn post",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/post/transcript": {
  "credits": 10,
  "desc": "Get a LinkedIn post video transcript",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET linkedin/post/with-comments": {
  "credits": 5,
  "desc": "Get a LinkedIn post together with its comments",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile": {
  "credits": 5,
  "desc": "Get LinkedIn user profile",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/about": {
  "credits": 5,
  "desc": "Get a member's account freshness signals (NOT the profile About section)",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/activity": {
  "credits": 5,
  "desc": "Get when a LinkedIn member was last active",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/all": {
  "credits": 5,
  "desc": "Get a member's entire profile, counts included, in one call",
  "dryRun": false,
  "label": "5-50 (metered): 5 credits for one profile with `url`. With `urls`, 5 credits per profile returned, from 5 for one profile up to 50 for the 10-profile maximum. Duplicate URLs are collapsed before the call and profiles that do not resolve are not charged, so a list with repeats or dead handles costs less than its length. A list where nothing resolves is a free 404.",
  "metered": true,
  "range": [
   5,
   50
  ]
 },
 "GET linkedin/profile/articles": {
  "credits": 5,
  "desc": "List Pulse articles a LinkedIn member published",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/certifications": {
  "credits": 5,
  "desc": "List a member's licenses and certifications",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/comments": {
  "credits": 5,
  "desc": "List a member's comments",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/complete": {
  "credits": 10,
  "desc": "Get a member's profile, experience, education, skills and recommendations",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET linkedin/profile/contact": {
  "credits": 5,
  "desc": "Get a member's public contact info",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/courses": {
  "credits": 5,
  "desc": "List a member's courses",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/educations": {
  "credits": 5,
  "desc": "List a member's education history",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/experiences": {
  "credits": 5,
  "desc": "List a member's work experiences",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/featured": {
  "credits": 5,
  "desc": "List the items a member features on their profile",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/full": {
  "credits": 5,
  "desc": "LinkedIn company profile, recent posts, and computed analytics in one call. Company pages only; a member's profile is `/v1/linkedin/profile/all`.",
  "dryRun": false,
  "label": "5-25 (metered): 5 credits for the profile and one page of posts. Each further page asked with `pages` (up to 5 in all) is 5 credits, the price of the posts endpoint's own page, and the pages not read because `posts` was reached, the feed ended or a page failed are refunded",
  "metered": true,
  "range": [
   5,
   25
  ]
 },
 "GET linkedin/profile/honors": {
  "credits": 5,
  "desc": "List a member's honors and awards",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/images": {
  "credits": 5,
  "desc": "List a member's image posts",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/interests/companies": {
  "credits": 5,
  "desc": "List companies a member follows",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/interests/groups": {
  "credits": 5,
  "desc": "List groups a member follows",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/interests/newsletters": {
  "credits": 5,
  "desc": "List newsletters a LinkedIn member follows",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/interests/schools": {
  "credits": 5,
  "desc": "List schools a LinkedIn member follows",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/interests/top-voices": {
  "credits": 5,
  "desc": "List Top Voices a LinkedIn member follows",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/languages": {
  "credits": 5,
  "desc": "List a member's languages",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/organizations": {
  "credits": 5,
  "desc": "List a member's organizations",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/patents": {
  "credits": 5,
  "desc": "List a member's patents",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/position-skills": {
  "credits": 5,
  "desc": "List a member's positions with the skills on each role",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/posted-jobs": {
  "credits": 5,
  "desc": "List jobs a LinkedIn member has posted",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/posts": {
  "credits": 5,
  "desc": "List a LinkedIn member's posts",
  "dryRun": false,
  "label": "5-200 (metered): 5 credits for a call with no `limit`, or `limit` at 50 or below. Above 50 the call is metered at 2 credits per post RETURNED: it holds `limit x 2` up front (the 100 maximum holds 200) and refunds down to the posts that actually came back, never below 5, so a member with 60 posts settles at 120 credits however high `limit` was set",
  "metered": true,
  "range": [
   5,
   200
  ]
 },
 "GET linkedin/profile/posts/archive": {
  "credits": 5,
  "desc": "Walk a LinkedIn member's COMPLETE post history, 100 posts a page, with exact publish times and share counts the other lanes cannot return. Metered: 5 credits per post returned, so try the cheaper /v1/linkedin/profile/posts first",
  "dryRun": false,
  "label": "5-500 (metered): 5 credits per post RETURNED. The call holds `limit x 5` up front - the default limit of 20 holds 100 and the 100 maximum holds 500 - and refunds down to the posts that actually came back, so a member with 12 posts settles at 60 credits however high `limit` was set. This is the most expensive read on the platform per row: check whether /v1/linkedin/profile/posts (5 credits up to 50 posts, 2 a post above that) already covers the window you need before walking the archive. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   500
  ]
 },
 "GET linkedin/profile/projects": {
  "credits": 5,
  "desc": "List a member's projects",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/publications": {
  "credits": 5,
  "desc": "List a member's publications",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/reactions": {
  "credits": 5,
  "desc": "List posts a LinkedIn member reacted to",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/recommendations": {
  "credits": 5,
  "desc": "List recommendations for a member",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/similar": {
  "credits": 5,
  "desc": "List LinkedIn members similar to a given profile",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/skills": {
  "credits": 5,
  "desc": "List a member's skills",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/skills/endorsers": {
  "credits": 5,
  "desc": "List who endorsed a member's skill",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/stats": {
  "credits": 5,
  "desc": "Get a member's follower + connection counts",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/test-scores": {
  "credits": 5,
  "desc": "List a member's test scores",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/top-position": {
  "credits": 5,
  "desc": "Get the company page of a member's top position",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/videos": {
  "credits": 5,
  "desc": "List a member's video posts",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/volunteers": {
  "credits": 5,
  "desc": "List a member's volunteer experiences",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET linkedin/profile/with-posts": {
  "credits": 10,
  "desc": "Get a member profile with follower and connection counts and recent posts",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET linkedin/search/companies": {
  "credits": 10,
  "desc": "Search LinkedIn company pages",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET linkedin/search/hashtag": {
  "credits": 10,
  "desc": "Search LinkedIn posts by hashtag",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET linkedin/search/industry": {
  "credits": 1,
  "desc": "Resolve an industry name to a LinkedIn industry id",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET linkedin/search/jobs": {
  "credits": 10,
  "desc": "Search LinkedIn jobs",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET linkedin/search/location": {
  "credits": 1,
  "desc": "Resolve a location to a LinkedIn geocode id",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET linkedin/search/people": {
  "credits": 10,
  "desc": "Search LinkedIn people",
  "dryRun": false,
  "label": "10-50 (metered): 10 credits for the list. include=profile holds 4 credits per row and keeps only the rows filled from a fresh lookup: at most 50 for the 10-row page, or 10 + 4 x limit when you pass `limit`. Rows served from cache are free, unfilled rows are refunded, and a repeat of a fully joined page within the list's cache window costs 0. The list is cached for 2 minutes and each profile lookup for 15 minutes. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   10,
   50
  ]
 },
 "GET linkedin/search/people/by-url": {
  "credits": 10,
  "desc": "Search LinkedIn people from a search-results URL",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET linkedin/search/posts": {
  "credits": 5,
  "desc": "Search public LinkedIn posts by keyword",
  "dryRun": true,
  "label": "1-56 (metered): 5 credits per page. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 8 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 8 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   1,
   56
  ]
 },
 "GET linkedin/search/schools": {
  "credits": 1,
  "desc": "Search LinkedIn schools",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET linkme/page": {
  "credits": 1,
  "desc": "Get Linkme profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET linktree/page": {
  "credits": 1,
  "desc": "Get Linktree page",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET naver/adult": {
  "credits": 1,
  "desc": "Check whether a Korean search term is adult-only (성인 검색어 판별)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET naver/ai-overview": {
  "credits": 1,
  "desc": "Get Naver's AI Briefing for a query",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET naver/blog": {
  "credits": 1,
  "desc": "Get a Naver blog's card and visitor counter (블로그 정보)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET naver/blog/posts": {
  "credits": 1,
  "desc": "List every post of a Naver blog, newest first (블로그 글 목록)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET naver/blog/search": {
  "credits": 1,
  "desc": "Search Naver Blog",
  "dryRun": true,
  "label": "1-9 (metered): 1 credit per page. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   9
  ]
 },
 "GET naver/brief": {
  "credits": 10,
  "desc": "One query across the Korean internet (5 Naver corpora) + optional digest.",
  "dryRun": false,
  "label": "10 (override; tier advanced)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET naver/cafearticle/search": {
  "credits": 1,
  "desc": "Search Naver Cafe articles",
  "dryRun": true,
  "label": "1-9 (metered): 1 credit per page. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   9
  ]
 },
 "GET naver/encyc/search": {
  "credits": 1,
  "desc": "Search Naver Encyclopedia",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET naver/errata": {
  "credits": 1,
  "desc": "Correct a mistyped Korean search query (오타변환)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET naver/image/search": {
  "credits": 1,
  "desc": "Search Naver Image",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET naver/kin/search": {
  "credits": 1,
  "desc": "Search Naver KnowledgeiN (지식iN)",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET naver/local/search": {
  "credits": 1,
  "desc": "Search Naver Local (장소 검색)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET naver/news/search": {
  "credits": 1,
  "desc": "Search Naver News",
  "dryRun": true,
  "label": "1-9 (metered): 1 credit per page. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   9
  ]
 },
 "GET naver/place": {
  "credits": 3,
  "desc": "Get a Naver Place card (플레이스 정보)",
  "dryRun": false,
  "label": "3 (override; tier advanced)",
  "metered": false,
  "range": [
   3,
   3
  ]
 },
 "GET naver/place/rank": {
  "credits": 4,
  "desc": "Check where a place ranks on Naver Map for keywords (플레이스 순위)",
  "dryRun": false,
  "label": "4-42 (metered): 4 credits per keyword, plus 2 credits when lat and lng are left out (the point is read from the place). The whole amount is refunded when the check fails.",
  "metered": true,
  "range": [
   4,
   42
  ]
 },
 "GET naver/place/reviews": {
  "credits": 5,
  "desc": "Get the newest visitor reviews of a Naver Place (방문자 리뷰)",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET naver/place/search": {
  "credits": 4,
  "desc": "Search Naver Map places for a keyword, in Naver's order (플레이스 검색)",
  "dryRun": false,
  "label": "4 (override; tier advanced)",
  "metered": false,
  "range": [
   4,
   4
  ]
 },
 "GET naver/search-trend": {
  "credits": 5,
  "desc": "Get Naver search-volume trend for Korean keywords (검색어트렌드)",
  "dryRun": false,
  "label": "5-55 (metered): 5 credits a call. With `breakdown`, 5 credits per segment that returns data: 10 for `gender` or `device`, 55 for all 11 age bands, held up front and refunded down.",
  "metered": true,
  "range": [
   5,
   55
  ]
 },
 "GET naver/shopping-insight/category": {
  "credits": 5,
  "desc": "Get Naver Shopping click trend for a category (쇼핑인사이트)",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET naver/shopping-insight/keyword": {
  "credits": 5,
  "desc": "Get Naver Shopping click trend for keywords inside a category (쇼핑인사이트)",
  "dryRun": false,
  "label": "5-25 (metered): 5 credits a call. With `breakdown`, 5 credits per keyword that returns data (up to 25 for 5 keywords), held up front and refunded down.",
  "metered": true,
  "range": [
   5,
   25
  ]
 },
 "GET naver/webkr/search": {
  "credits": 1,
  "desc": "Search Naver Web (웹문서)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET npm/package": {
  "credits": 1,
  "desc": "Get an npm package version",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET npm/search": {
  "credits": 1,
  "desc": "Search npm packages",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET on_page/page": {
  "credits": 1,
  "desc": "Run an on-page SEO audit for one URL",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET perplexity/research": {
  "credits": 1,
  "desc": "Web research via Perplexity Sonar",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET pillar/page": {
  "credits": 1,
  "desc": "Get Pillar page",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET pinterest/board": {
  "credits": 1,
  "desc": "Get Pinterest board",
  "dryRun": false,
  "label": "1-16 (metered): 1 credit for the page. include=engagement holds 1 credit per row, at most 15 (or `limit`), and keeps only the rows filled from a fresh lookup, so a page is at most 16 credits; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   16
  ]
 },
 "GET pinterest/pin": {
  "credits": 1,
  "desc": "Get Pinterest pin details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET pinterest/profile": {
  "credits": 1,
  "desc": "Get a Pinterest profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET pinterest/search": {
  "credits": 1,
  "desc": "Search Pinterest pins",
  "dryRun": true,
  "label": "1-34 (metered): 1 credit for the page. include=engagement holds 1 credit per row, at most 25 (or `limit`), and keeps only the rows filled from a fresh lookup, so a page is at most 26 credits; rows served from cache are free, unfilled rows are refunded, and a repeat of the same call within the cache window costs 0. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   34
  ]
 },
 "GET pinterest/trends": {
  "credits": 10,
  "desc": "Get Pinterest Trends for a country",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET pinterest/url-stats": {
  "credits": 1,
  "desc": "Get Pinterest save counts for external URLs",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET pinterest/user/boards": {
  "credits": 1,
  "desc": "List Pinterest user boards",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET polymarket/research": {
  "credits": 5,
  "desc": "Polymarket prediction markets: multi-query research",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET polymarket/search": {
  "credits": 1,
  "desc": "Search Polymarket prediction markets",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET prism/adverse-screen": {
  "credits": 25,
  "desc": "Screen a person's public social profiles for adverse posts, with every flag citing its post, for human review.",
  "dryRun": false,
  "label": "25-75 (metered): 25 credits for one profile, plus 10 for each further profile (4 profiles cost 55). Profiles that could not be screened are refunded their share, and a call that screened nothing keeps 5",
  "metered": true,
  "range": [
   25,
   75
  ]
 },
 "GET prism/ai-visibility": {
  "credits": 2,
  "desc": "AI Share-of-Voice / GEO monitoring: prompt set x reruns to per-brand appearance-% per AI engine plus a cited-domain ranking.",
  "dryRun": false,
  "label": "2-1605 (metered): 2 credits per probe, where a probe is one prompt run once on one engine, so the charge is `2 x prompts x runs x engines`. On the defaults (both engines, 8 runs) a 5-prompt audit is 160 credits. `include=web_baseline` adds a flat 5. The 1,605 ceiling is the 20-prompt, 20-run, two-engine worst case with the baseline on - `preset=quick` holds far less, and the hold settles down to the probes that actually completed",
  "metered": true,
  "range": [
   2,
   1605
  ]
 },
 "GET prism/answers": {
  "credits": 15,
  "desc": "Multi-engine AI consensus: one question → Perplexity + Grok + Tavily answers verbatim, merged citations, and an agreement matrix.",
  "dryRun": false,
  "label": "15 (override; tier premium)",
  "metered": false,
  "range": [
   15,
   15
  ]
 },
 "GET prism/app-reviews": {
  "credits": 15,
  "desc": "Cross-store app review intelligence (Google Play + App Store): translated, clustered, sentiment-scored.",
  "dryRun": false,
  "label": "10-15 (metered): 10 credits for one store, 15 for both. A bare `query` resolves both stores and costs 15; naming a single store in `stores`, or passing only one of `google_play_id` / `app_store_id`, costs 10. A store that returns no reviews gives back its 5, and a failed topic reading gives back 5",
  "metered": true,
  "range": [
   10,
   15
  ]
 },
 "GET prism/apps-lookup": {
  "credits": 30,
  "desc": "One app across Google Play + the App Store: resolved, title-matched, and compared into a cross-store rating + listing report.",
  "dryRun": false,
  "label": "30 (override; tier premium)",
  "metered": false,
  "range": [
   30,
   30
  ]
 },
 "GET prism/audience-language": {
  "credits": 2,
  "desc": "Language mix of the people commenting on a creator's recent posts, beside the follower sample on TikTok.",
  "dryRun": false,
  "label": "2-26 (metered): Floor 2 credits (one YouTube post: the channel list plus one comment page). Each further comment page is 1 credit, or 5 on Instagram, up to 5 posts. TikTok also opens the audience sample (5) and one follower page (1). Unopened pages are refunded. Five Instagram posts is 26 credits.",
  "metered": true,
  "range": [
   2,
   26
  ]
 },
 "GET prism/audience-overlap": {
  "credits": 20,
  "desc": "How much two TikTok creators' commenter audiences overlap. Jaccard, shared-fan count, and a confidence label.",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET prism/audience-questions": {
  "credits": 30,
  "desc": "The real questions a topic's audience asks: harvested from Reddit + YouTube threads (Naver KnowledgeiN for Korean topics) and clustered by intent (who/what/why/how/vs).",
  "dryRun": false,
  "label": "30 (override; tier premium)",
  "metered": false,
  "range": [
   30,
   30
  ]
 },
 "GET prism/brand-mentions": {
  "credits": 50,
  "desc": "Brand mention volume time-series, sentiment split, top sources, and recent mentions for one keyword.",
  "dryRun": false,
  "label": "50 (override; tier advanced)",
  "metered": false,
  "range": [
   50,
   50
  ]
 },
 "GET prism/brief-check": {
  "credits": 15,
  "desc": "Check a creator post against a campaign brief: talking points, forbidden claims, and disclosure.",
  "dryRun": false,
  "label": "15 credits per post (provisional). Caption and transcript are pulled; each talking point is scored and quoted. A missing transcript is reported, never treated as a pass.",
  "metered": false,
  "range": [
   15,
   15
  ]
 },
 "GET prism/campaign": {
  "credits": 35,
  "desc": "Campaign tracker: pre/during/post volume lift, cross-platform engagement, and ranked top amplifiers for a hashtag or phrase.",
  "dryRun": false,
  "label": "35 (override; tier advanced)",
  "metered": false,
  "range": [
   35,
   35
  ]
 },
 "GET prism/comment-leads": {
  "credits": 1,
  "desc": "Buyer leads from the comments under the posts a keyword search returns, opening only the posts worth opening.",
  "dryRun": false,
  "label": "0-243 (metered): Pay for what is opened: 1 credit a search page, 1 credit a comment page fetched and 1 credit for every started 25 comments labelled. The default request holds 37 and refunds what did not run; judging which posts to open is free",
  "metered": true,
  "range": [
   0,
   243
  ]
 },
 "GET prism/comments": {
  "credits": 1,
  "desc": "Every comment on a post, replies nested, server-paginated to completion.",
  "dryRun": false,
  "label": "2-200 (metered): 1 credit per comment page scanned (5 on LinkedIn) plus 1 per replies call that returned replies. An Instagram post URL is a flat 5 credits whatever `max` you pass, plus 1 per replies call only when you send `replies=true`",
  "metered": true,
  "range": [
   2,
   200
  ]
 },
 "GET prism/creator-card": {
  "credits": 5,
  "desc": "One handle, unified author cards across TikTok, Instagram, YouTube, X (and more).",
  "dryRun": false,
  "label": "5-8 (metered): 5 credits covering any 4 platforms, plus 1 credit per platform beyond 4. The default selection is 4 platforms, so the 7-platform maximum is 8 credits",
  "metered": true,
  "range": [
   5,
   8
  ]
 },
 "GET prism/creator-vet": {
  "credits": 50,
  "desc": "Vet a creator before partnering: engagement quality, commenter authenticity, posting cadence, and controversy signals, optionally across platforms.",
  "dryRun": false,
  "label": "50-75 (metered): 50 credits for the standard vet. `include=cross_platform` raises it to 75 for the cross-platform identity check on top",
  "metered": true,
  "range": [
   50,
   75
  ]
 },
 "GET prism/creators": {
  "credits": 1,
  "desc": "Find creators (influencers) who post about a niche on TikTok, Instagram, YouTube, X and LinkedIn, or measure and rank creators you already have, in one call or as a background run.",
  "dryRun": true,
  "label": "Metered: each search and lookup at its own price; a run spends up to max_credits, 500 if you send none: Each platform search is billed at that platform's own search price, only when it returns rows; a search that fails, finds nothing or is served from cache costs 0. A creator's profile lookup costs 1 credit (LinkedIn 5), a posts walk the post page's price, and judging 1 credit per started 5 creators per pass. Compiling a prompt, the metrics, the score, the filters and paging are free. max_credits is the most the whole run may spend: 500 when you send none, or the lower or higher limit you send. The run is billed only for what it spends, a request expected to cost more is refused free before anything is spent, and dry_run=true shows the expected cost free.",
  "metered": false,
  "range": null
 },
 "GET prism/crisis-postmortem": {
  "credits": 35,
  "desc": "Crisis post-mortem: a who-said-what-first timeline across web, Reddit, Hacker News, and social, with an origin, peak, propagation sequence, and a grounded narrative.",
  "dryRun": false,
  "label": "35 (override; tier advanced)",
  "metered": false,
  "range": [
   35,
   35
  ]
 },
 "GET prism/crisis-radar": {
  "credits": 15,
  "desc": "Stateless crisis breach check: a z-score on daily mention volume and negative share, with on-breach confirmation and a severity grade.",
  "dryRun": false,
  "label": "15-45 (metered): 15 credits for the baseline breach check. `confirm=true` escalates to the full 45-credit investigation. Run the baseline first and escalate only when it reports a breach: that is the whole point of the two-step shape",
  "metered": true,
  "range": [
   15,
   45
  ]
 },
 "GET prism/demand-signals": {
  "credits": 30,
  "desc": "Consumer-demand nowcast: app-review velocity, web mention slope, Reddit velocity, and commerce review levels, fused into a published demand index.",
  "dryRun": false,
  "label": "30 (override; tier advanced)",
  "metered": false,
  "range": [
   30,
   30
  ]
 },
 "GET prism/devtool-pulse": {
  "credits": 20,
  "desc": "Developer-brand health: a devtool's repo dossier + Hacker News reaction + Reddit chatter + dev-blog echo, in one call.",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET prism/discover": {
  "credits": 1,
  "desc": "Search many platforms for keywords or a description, keep a date window, judge every row and return the posts, in one call or as a background run.",
  "dryRun": true,
  "label": "Metered: each platform search at its own price; a run spends up to max_credits, 500 if you send none: Each platform search is billed at that platform's own search price, only when it returns rows; a search that fails, finds nothing or is served from cache costs 0. Judging against your keywords is free; judging against a different context costs 1 credit per started 15 rows, and each label costs 1 credit per started 25 rows. max_credits is the most the whole run may spend, judging, joins and page bodies included: 500 when you send none, or the lower or higher limit you send. The run is billed only for what it spends, a request expected to cost more is refused free before anything is spent, and dry_run=true shows the expected cost free. A search still running when the call answers bills when it finishes, after the answer: credits_used leaves it out and data.run.credits.pending shows the most it can add.",
  "metered": false,
  "range": null
 },
 "GET prism/earliness": {
  "credits": 25,
  "desc": "How early a term appeared on each platform, before Trends and before ads.",
  "dryRun": false,
  "label": "25 credits (provisional). One date-sorted page per platform, Google Trends over five years, and one page of the TikTok and Meta ad libraries. A lane that does not answer is listed and is not a first-seen date.",
  "metered": false,
  "range": [
   25,
   25
  ]
 },
 "GET prism/earned-media": {
  "credits": 25,
  "desc": "A brand's earned-media footprint: news + tech-press + fresh-web clips, deduped and ranked, with an outlet-coverage rollup.",
  "dryRun": false,
  "label": "25 (override; tier advanced)",
  "metered": false,
  "range": [
   25,
   25
  ]
 },
 "GET prism/employer-brand": {
  "credits": 30,
  "desc": "A company's employer brand: what people say about working there across Reddit, the web, YouTube, Naver, and the company's own LinkedIn voice.",
  "dryRun": false,
  "label": "30 (override; tier premium)",
  "metered": false,
  "range": [
   30,
   30
  ]
 },
 "GET prism/find-accounts": {
  "credits": 6,
  "desc": "Turn a person's or a company's name into ranked candidate accounts on Instagram, TikTok, X and LinkedIn (Threads, YouTube and Facebook pages on request), with a match level and a match confidence per platform, for human review.",
  "dryRun": false,
  "label": "2-35 (metered): The searches at their own prices (1 credit each for Instagram, TikTok and X, 10 for LinkedIn) plus 1 credit per platform judged: 6 credits for a person by default, 17 for a company (LinkedIn included). Threads, YouTube or Facebook, when named, is 1 credit for its search plus 1 for its judging (a Facebook page is never looked up by `profile_check`). With profile_check=true each profile lookup is added at its own price (1 credit on Instagram, TikTok and Threads, 5 for a company page on LinkedIn): one lookup per platform, except a company's Instagram and TikTok, where the top two candidates are looked up before the ranking and the leading one after it when it ranked lower, so at most 3 lookups (3 credits) per platform. With profile_check_scope=leader every platform makes one lookup, of the leading candidate. For a company with `website`, a LinkedIn search that fails is answered by `linkedin/company/by-domain` at its 5 credits instead of the search's 10, and nothing when it fails too. A search that fails, a platform that could not be judged and a lookup that was not made or failed are refunded",
  "metered": true,
  "range": [
   2,
   35
  ]
 },
 "GET prism/format-lift": {
  "credits": 4,
  "desc": "Which hook works for this creator, measured against their own posts.",
  "dryRun": false,
  "label": "4-8 (metered): 4 credits (provisional) for one page of the creator's recent posts. With `pages` (2 to 5), each page after the first is 1 credit, the price of the post endpoint's own page, and the pages not read because the feed ended or a page failed are refunded, so 5 pages cost at most 8 credits. Each post is compared with that creator's own median. A bucket with fewer than eight posts lists the count and leaves the median empty.",
  "metered": true,
  "range": [
   4,
   8
  ]
 },
 "GET prism/handle-audit": {
  "credits": 5,
  "desc": "Should you pull this handle? One call scores a handle across platforms, ranks the best ones, and projects the data volume + credit cost to pull it.",
  "dryRun": false,
  "label": "5-8 (metered): 5 credits for any selection of up to 4 supported platforms; +1 credit per selected platform beyond 4",
  "metered": true,
  "range": [
   5,
   8
  ]
 },
 "GET prism/investigate": {
  "credits": 1,
  "desc": "A bounded read-only walk over SocialCrawl endpoints that turns a research goal into a trail of searches, profiles and comments.",
  "dryRun": false,
  "label": "Holds `budget` credits (default 40, max 200) up front and refunds what the walk does not spend. Each underlying page is charged at its own price. Deciding the next step is free.",
  "metered": false,
  "range": null
 },
 "GET prism/jobs": {
  "credits": 0,
  "desc": "List the API key's background jobs, newest first.",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET prism/jobs/{job_id}": {
  "credits": 0,
  "desc": "Status and results of one background job.",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET prism/korea-gap": {
  "credits": 40,
  "desc": "What the world is talking about that Korea isn't (and vice versa): the global vs Korean (Naver) conversation gap for a brand/topic.",
  "dryRun": false,
  "label": "15-40 (metered): 15 credits for the web-only read. The default `include` carries the social leg, which makes the call 40; pass an `include` without `social` to stay at 15",
  "metered": true,
  "range": [
   15,
   40
  ]
 },
 "GET prism/launch-echo": {
  "credits": 20,
  "desc": "How a launch landed: the Hacker News reaction (top threads + comments), the dev-blog echo, and an optional repo dossier.",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET prism/leads": {
  "credits": 50,
  "desc": "Ranked feed of public conversations where people seek alternatives to or are switching from a competitor.",
  "dryRun": false,
  "label": "50 (override; tier advanced)",
  "metered": false,
  "range": [
   50,
   50
  ]
 },
 "GET prism/lookup": {
  "credits": 0,
  "desc": "Universal post/product URL dispatcher: any post, video, product or repo link → the right detail endpoint's unified response.",
  "dryRun": false,
  "label": "the resolved endpoint's own price, with no routing surcharge: 1 credit for most social lookups and 5 for the advanced ones (Amazon, LinkedIn). The `resolved.endpoint` field in the response names the endpoint that was charged",
  "metered": false,
  "range": [
   1,
   5
  ]
 },
 "GET prism/mentions": {
  "credits": 1,
  "desc": "Public posts and comments that mention a handle or contain a link, from the first page of each search that can find them.",
  "dryRun": false,
  "label": "1-9 (metered): 1 credit for each X or Reddit page, 5 for an Instagram tag page, 1 for a web page. A default call holds 3. A page with no verified row is refunded. Facebook, Threads and TikTok are not searched.",
  "metered": true,
  "range": [
   1,
   9
  ]
 },
 "GET prism/org-radar": {
  "credits": 26,
  "desc": "A GitHub org's footprint: its top repos each expanded into a full dossier (releases, issue load, top request/complaint), rolled up.",
  "dryRun": false,
  "label": "6-51 (metered): 1 credit for the org read plus 5 per repository expanded into a dossier. The default of 5 repos is 26 credits, a single repo is 6, and the 10-repo maximum is 51. Set `repos` to bound it before calling",
  "metered": true,
  "range": [
   6,
   51
  ]
 },
 "GET prism/product-reviews": {
  "credits": 30,
  "desc": "A product's reviews across Amazon + Google Shopping + Trustpilot, folded into a cross-marketplace rating + themed pros/cons report.",
  "dryRun": false,
  "label": "30 (override; tier premium)",
  "metered": false,
  "range": [
   30,
   30
  ]
 },
 "GET prism/profile/comments": {
  "credits": 1,
  "desc": "New comments on a profile's recent posts, in one list, newest first.",
  "dryRun": false,
  "label": "2-2428 (metered): each page actually read, at that endpoint's own price: the post list page (1 credit) plus the comment pages of each post that returned a new comment (5 credits a page on Instagram, 1 on Facebook, YouTube, TikTok and X). A post whose comments are all older than `since` costs nothing, so a call that finds no new comment costs only the post list page. With `replies=true`, plus 1 credit per replies call that returned replies. The call holds the most that `posts` and `per_post` can take (251 credits for Instagram's defaults, plus up to 100 replies pages, 300 on Instagram, with `replies=true`) and refunds the rest",
  "metered": true,
  "range": [
   2,
   2428
  ]
 },
 "GET prism/reputation": {
  "credits": 30,
  "desc": "A brand's cross-source reputation. Trustpilot + app stores + Google Business + web sentiment, blended into one weighted score with themed pros/cons.",
  "dryRun": false,
  "label": "30 (override; tier premium)",
  "metered": false,
  "range": [
   30,
   30
  ]
 },
 "GET prism/review-integrity": {
  "credits": 30,
  "desc": "Cross-source review integrity verdict (statistical, deterministic).",
  "dryRun": false,
  "label": "30 (override; tier premium)",
  "metered": false,
  "range": [
   30,
   30
  ]
 },
 "GET prism/share-of-voice": {
  "credits": 40,
  "desc": "Engagement-weighted Share of Voice across 2-5 brands, with web+social split, emotion overlay, and ESOV.",
  "dryRun": false,
  "label": "20-200 (metered): 40 credits per brand with the social leg, which is the default, or 20 per brand for the web-only read. Up to 5 brands per call, so the 200-credit ceiling is 5 brands with social and dropping `social` from `include` halves it. Price the call as `brands x per-brand` before you send it - this is the most expensive composite on the API",
  "metered": true,
  "range": [
   20,
   200
  ]
 },
 "GET prism/trend-board": {
  "credits": 30,
  "desc": "What is rising in one country today, with no keyword in: breakout TikTok posts, sounds, hashtags, and Google searches.",
  "dryRun": false,
  "label": "30 credits flat (provisional). One call reads TikTok's local feed, TikTok's hashtag board, Google Trending Now, up to 5 author pages and up to 3 sounds. A source that does not answer is listed under unavailable and its section is empty. Only a call where the feed, the hashtag board and Google Trending Now all fail is refunded.",
  "metered": false,
  "range": [
   30,
   30
  ]
 },
 "GET prism/truthsocial-pulse": {
  "credits": 20,
  "desc": "A Truth Social handle's pulse: profile, recent posts, per-post detail drill, and the news echo, in one call.",
  "dryRun": false,
  "label": "20 (override; tier advanced)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET prism/video-intel": {
  "credits": 5,
  "desc": "One video URL → detail + stats + transcript + top comments + commenter sample, across YouTube/TikTok/Rumble/Instagram.",
  "dryRun": false,
  "label": "5-15 (metered): 5 credits for the video detail, stats and comments. `include=transcript` adds 10, which is exactly what the standalone transcript endpoint charges, so the bundle never costs more than running the two calls yourself",
  "metered": true,
  "range": [
   5,
   15
  ]
 },
 "GET prism/voice": {
  "credits": 5,
  "desc": "One person's public posts across X, Threads, Bluesky, and Truth Social, time-merged.",
  "dryRun": false,
  "label": "5 (override; tier advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET producthunt/launches": {
  "credits": 1,
  "desc": "List current Product Hunt launches",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET producthunt/leaderboard": {
  "credits": 1,
  "desc": "Get a Product Hunt leaderboard for any day, week, month or year since 2013",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET producthunt/product": {
  "credits": 1,
  "desc": "Get a Product Hunt product and its launch",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET producthunt/product/comments": {
  "credits": 1,
  "desc": "List the comments on a Product Hunt launch",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET producthunt/topic": {
  "credits": 1,
  "desc": "List the products in a Product Hunt topic",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET pypi/project": {
  "credits": 1,
  "desc": "Get a PyPI project release",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET quora/answers": {
  "credits": 5,
  "desc": "Search Quora answers",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET quora/post": {
  "credits": 5,
  "desc": "Get a Quora question",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET quora/posts": {
  "credits": 5,
  "desc": "Search Quora space posts",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET quora/profiles": {
  "credits": 5,
  "desc": "Search Quora profiles",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET quora/search": {
  "credits": 5,
  "desc": "Search Quora questions",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET quora/spaces": {
  "credits": 5,
  "desc": "Search Quora Spaces",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET quora/topics": {
  "credits": 5,
  "desc": "Search Quora topics",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET realtor/property": {
  "credits": 1,
  "desc": "Get a Realtor.com home",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET realtor/search": {
  "credits": 1,
  "desc": "Search Realtor.com listings",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET reddit/domain/posts": {
  "credits": 1,
  "desc": "List the Reddit posts that link to a site",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET reddit/omni-search": {
  "credits": 1,
  "desc": "Reddit VoC sweep: one keyword → threads across all of Reddit with subreddit attribution and top comments inline.",
  "dryRun": false,
  "label": "5-9 (metered): 1 credit for the search page plus 1 per thread SUCCESSFULLY expanded, with a floor of 5. The call holds `1 + threads` up front (the 8-thread maximum holds 9) and refunds every thread that failed to expand, so the floor is what most sweeps cost. Running the same sweep by hand - one reddit/search plus eight reddit/post/comments calls - costs the same 9 at best and gives you no subreddit rollup",
  "metered": true,
  "range": [
   5,
   9
  ]
 },
 "GET reddit/post": {
  "credits": 1,
  "desc": "Get a Reddit post",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET reddit/post/comments": {
  "credits": 5,
  "desc": "List Reddit post comments",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET reddit/post/transcript": {
  "credits": 10,
  "desc": "Get a Reddit video post transcript",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET reddit/profile": {
  "credits": 1,
  "desc": "Get a Reddit user profile",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit. include=activity holds 1 more and keeps it only when the lookup fills at least one of the four activity fields, so a call is at most 2 credits; a repeat within the cache window is 1.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET reddit/profile/comments": {
  "credits": 1,
  "desc": "Read a Reddit account's own comment history, newest first, deeper than any search index reaches. Metered: 2 credits per comment returned, so try /v1/reddit/search/comments?query=author:name first",
  "dryRun": true,
  "label": "2-204 (metered): 2 credits per comment returned. A limit of 25 holds 50 credits and settles down to the number of comments that actually came back; an account with no comments costs nothing. The default labels (sentiment, question, purchase_intent, complaint) are included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "range": [
   2,
   204
  ]
 },
 "GET reddit/profile/posts": {
  "credits": 1,
  "desc": "List a Reddit user's posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET reddit/search": {
  "credits": 1,
  "desc": "Search Reddit posts. Each row is scored for relevance to the query by default and none is dropped; send relevance=filter to drop the off-topic rows.",
  "dryRun": true,
  "label": "1-73 (metered): 1 credit for the search page. include_body=true reserves up to 25 extra credits and refunds every one it does not spend. Rows now arrive with their bodies, and a link post has no body to fetch, so a row is only charged for when a body actually comes back: on most pages nothing is spent and the page costs 1 credit. With limit above 25: 1 credit per 25 posts returned, never less than 1. The call holds limit / 25 credits (rounded up, at most 40) and refunds the rest once the posts are counted; posts left out by since or until are not counted. include=media holds 1 more for each of the first 25 posts and keeps it only for a post whose media came back. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "range": [
   1,
   73
  ]
 },
 "GET reddit/search/comments": {
  "credits": 1,
  "desc": "Search Reddit comments",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET reddit/search/media": {
  "credits": 1,
  "desc": "Search Reddit image and video posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET reddit/subreddit": {
  "credits": 1,
  "desc": "List Reddit subreddit posts",
  "dryRun": true,
  "label": "1-30 (metered): 1 credit a page. include=media holds 1 more for each of up to 25 posts and keeps it only for a post whose media came back; text and link posts are never looked up, so their credits are refunded. A repeat within the cache window is 0. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   30
  ]
 },
 "GET reddit/subreddit/details": {
  "credits": 1,
  "desc": "Get Reddit subreddit details",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit. include=community holds 1 more and keeps it only when the lookup returns the community's topics, so a call is at most 2 credits; a repeat within the cache window is 0.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET reddit/subreddit/search": {
  "credits": 1,
  "desc": "Search within a subreddit",
  "dryRun": false,
  "label": "1-26 (metered): 1 credit for the search page. With include_body=true, 1 extra credit per post that comes back with a body, up to 25 per page, unused credits refunded. Link posts have no body and are not charged for. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   26
  ]
 },
 "GET reddit/subreddits/search": {
  "credits": 1,
  "desc": "Find subreddits by topic",
  "dryRun": false,
  "label": "1-26 (metered): 1 credit for the page. include=details holds 1 credit per row, at most 25 (or `limit`), and keeps only the rows filled from a fresh lookup, so a page is at most 26 credits; rows served from cache are free, unfilled rows are refunded, and a repeat within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   26
  ]
 },
 "GET reddit/users/search": {
  "credits": 1,
  "desc": "Search Reddit accounts by name or keyword",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET redfin/property": {
  "credits": 1,
  "desc": "Get a Redfin home with its price and tax history",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit for the home. include=details holds 1 credit more and keeps it only when the details land; a lookup that fills nothing is refunded.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET redfin/search": {
  "credits": 1,
  "desc": "Search Redfin listings",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET rumble/channel/videos": {
  "credits": 1,
  "desc": "List videos for a Rumble channel",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET rumble/search": {
  "credits": 1,
  "desc": "Search Rumble videos",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET rumble/video": {
  "credits": 1,
  "desc": "Get a Rumble video",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET rumble/video/comments": {
  "credits": 1,
  "desc": "List top-level comments on a Rumble video",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET rumble/video/transcript": {
  "credits": 10,
  "desc": "Get a Rumble video transcript",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET search/creators": {
  "credits": 10,
  "desc": "Fused creator discovery across TikTok, Threads, and Instagram, ranked by relevance, followers, and verification. YouTube, X, and Facebook people are opt-in via sources=.",
  "dryRun": false,
  "label": "10-24 (metered): 10 credits flat, with a coverage-based partial refund. A search no source has a creator for answers 200 with an empty `creators` and `empty_reason: no_matches`, at 0 credits. Adding brief= adds 2 credits, refunded when the judging step could not answer for every judged creator. With country=, the searches and lookups it runs are billed on top, each at its own endpoint's price: 1 credit for the TikTok search page, 1 for the Google page and 1 per Instagram profile looked up (at most 10, and free for a profile looked up recently), so at most 12 more. data.legs lists each one with its credits, and the 10 are refunded when no creator is found. A cached page is free.",
  "metered": true,
  "range": [
   10,
   24
  ]
 },
 "GET search/everywhere": {
  "credits": 20,
  "desc": "Universal social search across 18 platforms",
  "dryRun": false,
  "label": "20 (override; tier standard)",
  "metered": false,
  "range": [
   20,
   20
  ]
 },
 "GET search/forums": {
  "credits": 10,
  "desc": "Fused forum search across Reddit, Hacker News, and Naver 지식iN/카페, with top comments inline on hero threads by default.",
  "dryRun": false,
  "label": "10 (override; tier standard)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET search/multi": {
  "credits": 1,
  "desc": "One query, each platform's own search results, in one call at each platform's own price.",
  "dryRun": true,
  "label": "0-30 (metered): Metered, usually 1-14 credits: each platform is billed at its own endpoint's price, per platform, exactly as a direct call to that endpoint is billed (TikTok, Instagram, YouTube, Reddit, Threads, X and Facebook 1 credit a page, Telegram 2, LinkedIn 5). A platform whose page found nothing or failed costs nothing, and a platform page served from cache is free. A Threads phrase that Threads does not recognise is expanded into narrower searches, as on /v1/threads/search, and costs 1 credit per search that returned posts. With expand=context every platform runs your phrase plus expand_queries planned searches (3 by default, 3 at most), each billed as its own page, so the range above is multiplied by 1 plus expand_queries and the estimate quotes it that way. The searches inside a platform judge their rows for free; relevant_to= or label= is billed once on the request, for the rows of the merged page. data.sources.<platform>.credits shows each platform's charge and credits_used the total. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 8 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 8 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "range": [
   0,
   30
  ]
 },
 "GET search/news": {
  "credits": 1,
  "desc": "Planned multi-country news search: one query, localized and fanned out across two independent news indexes in a single call.",
  "dryRun": false,
  "label": "2-62 (metered): 2 credits + 1 credit per google leg that returns at least one article (upfront hold 2 + min(5 x countries, max_legs, 12), maximum 14 on the default engine). Adding the bing engine adds 1 credit per 5 articles it returns, because that engine is priced per article rather than per call; the absolute ceiling with both engines is 62. The hold always settles down to the actual charge, and empty, skipped or failed legs bill 0.",
  "metered": true,
  "range": [
   2,
   62
  ]
 },
 "GET sephora/availability": {
  "credits": 5,
  "desc": "Get Sephora in-store availability for a sku",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET sephora/brand/products": {
  "credits": 5,
  "desc": "List Sephora products for a brand",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET sephora/brands": {
  "credits": 1,
  "desc": "List Sephora brands",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET sephora/categories": {
  "credits": 1,
  "desc": "List Sephora root categories",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET sephora/category": {
  "credits": 5,
  "desc": "Browse Sephora products in a category",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET sephora/category/data": {
  "credits": 1,
  "desc": "Get a Sephora category and its children",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET sephora/product": {
  "credits": 5,
  "desc": "Get a Sephora product by id or URL",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET sephora/reviews": {
  "credits": 5,
  "desc": "Get Sephora product reviews",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET sephora/search": {
  "credits": 5,
  "desc": "Search Sephora products by keyword",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET sephora/search/suggestions": {
  "credits": 1,
  "desc": "Get Sephora search suggestions",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET sephora/stores": {
  "credits": 1,
  "desc": "Find Sephora stores near a coordinate",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET snapchat/profile": {
  "credits": 1,
  "desc": "Get Snapchat user profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET snapchat/spotlight/comments": {
  "credits": 1,
  "desc": "List comments on a Snapchat Spotlight",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET soundcloud/track": {
  "credits": 1,
  "desc": "Get a SoundCloud track",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET spotify/album": {
  "credits": 1,
  "desc": "Get a Spotify album",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET spotify/artist": {
  "credits": 1,
  "desc": "Get a Spotify artist",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET spotify/playlist": {
  "credits": 1,
  "desc": "Get a Spotify playlist and its tracks",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET spotify/podcast": {
  "credits": 1,
  "desc": "Get a Spotify podcast",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET spotify/podcast/episodes": {
  "credits": 1,
  "desc": "List a Spotify podcast's episodes",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET spotify/search": {
  "credits": 1,
  "desc": "Search Spotify",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET spotify/track": {
  "credits": 1,
  "desc": "Get a Spotify track",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET sprouts/product": {
  "credits": 1,
  "desc": "Get a Sprouts product by link",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET sprouts/search": {
  "credits": 1,
  "desc": "Search Sprouts products",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET stackoverflow/question": {
  "credits": 1,
  "desc": "Get a Stack Overflow question",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET stackoverflow/question/answers": {
  "credits": 1,
  "desc": "Get the answers to a Stack Overflow question",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET stackoverflow/question/comments": {
  "credits": 1,
  "desc": "Get the comments on a Stack Overflow question",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET stackoverflow/search": {
  "credits": 1,
  "desc": "Search Stack Overflow questions",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET steam/app": {
  "credits": 1,
  "desc": "Get a Steam app by id",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET steam/search": {
  "credits": 1,
  "desc": "Search the Steam store",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET target/categories": {
  "credits": 1,
  "desc": "List the Target category taxonomy",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET target/category": {
  "credits": 5,
  "desc": "Browse Target products in a category",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET target/product": {
  "credits": 5,
  "desc": "Get a Target product by TCIN",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET target/reviews": {
  "credits": 5,
  "desc": "Get Target product reviews",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET target/stores": {
  "credits": 1,
  "desc": "Find Target stores near a location",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tavily/crawl": {
  "credits": 1,
  "desc": "Crawl a website with LLM-driven path selection",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tavily/extract": {
  "credits": 1,
  "desc": "Extract clean content from one or more URLs",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tavily/map": {
  "credits": 1,
  "desc": "Map a website's sitegraph",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tavily/search": {
  "credits": 1,
  "desc": "Tavily web search with optional LLM-generated answer",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET telegram/post": {
  "credits": 1,
  "desc": "Get Telegram post",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET telegram/post/comments": {
  "credits": 1,
  "desc": "List the comments on a Telegram post",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET telegram/profile": {
  "credits": 1,
  "desc": "Get Telegram channel profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET telegram/profile/posts": {
  "credits": 1,
  "desc": "List Telegram channel posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET telegram/search": {
  "credits": 2,
  "desc": "Search Telegram channels by keyword",
  "dryRun": true,
  "label": "2-16 (metered): 2 credits for the page. include=details holds 1 credit per channel (at most 10 a page, fewer with limit) and keeps only the channels filled from a fresh lookup, so a page is at most 12 credits; channels served from cache are free, unfilled channels are refunded, and a search that finds no public channel costs 0. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   2,
   16
  ]
 },
 "GET threads/post": {
  "credits": 1,
  "desc": "Get Threads post details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET threads/post/comments": {
  "credits": 1,
  "desc": "Get comments on a Threads post",
  "dryRun": true,
  "label": "1-14 (metered): 1 credit for the bundled window of about 20 replies, which is what a call with no `limit`, or `limit` at 25 or below, costs. Above 25 the deeper lane is metered at 1 credit per 5 replies RETURNED: the call holds `ceil(limit / 5)` up front (the 50 maximum holds 10) and refunds down to what came back, so a post with 12 replies settles at 3 credits however high `limit` was set The default labels (sentiment, question, purchase_intent, complaint) are included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "range": [
   1,
   14
  ]
 },
 "GET threads/profile": {
  "credits": 1,
  "desc": "Get Threads user profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET threads/search": {
  "credits": 1,
  "desc": "Search Threads posts",
  "dryRun": true,
  "label": "1-218 (metered): 1 credit per result window. A call with no `limit` is one window and costs exactly 1. With `limit` set the walker consumes `ceil(limit / 15)` windows - 4 for limit=50, 7 for the 100 maximum - holds that many up front and refunds every window it did not need. Query relaxation can add up to 4 more windows on a page-1 request, billed only for the relaxed searches that returned posts and refunded for the ones that did not; send `expand=false` to hold none of them. When your balance, or the API key's limit, covers the call without them but not with them, it runs as `expand=false` instead of answering 402, and `data._warnings` says so. A request carrying a cursor never relaxes, so a pagination loop's last hop costs nothing extra. With `include=engagement` the call also holds 20 credits and keeps 1 for each of the first 20 posts whose view count or display name it filled from a fresh lookup; posts served from the post lookup's cache (10 minutes) are free, a post Threads has published no view count for is free (it still gets its pinned flag), and the rest is refunded. With `include=country` the call also holds 2 credits for each of up to 20 authors and keeps 2 for each author whose declared country it filled from a fresh lookup; an author on several posts is looked up once, and the rest is refunded. With `coverage=full` the call is priced per post instead: it holds 3 credits for each post asked for (60 for the default 20, 150 for the 50 maximum) and keeps 3 for each post returned, with no window or relaxation charge; a page with no matching post is free. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "range": [
   1,
   218
  ]
 },
 "GET threads/search/users": {
  "credits": 1,
  "desc": "Search Threads users",
  "dryRun": false,
  "label": "1-13 (metered): 1 credit for the identity window, which is what a call with no `include` costs. With `include=profile` the call holds 1 credit per row of the page (12, or `limit`) and keeps 1 for each account it filled from a fresh lookup; accounts served from the profile lookup's cache (15 minutes) are free and the rest is refunded, so a call costs 13 at most",
  "metered": true,
  "range": [
   1,
   13
  ]
 },
 "GET threads/user/posts": {
  "credits": 1,
  "desc": "List Threads user posts",
  "dryRun": false,
  "label": "1-167 (metered): 1 credit for the bundled window of about 15 posts, which is what a call with no `limit`, or `limit` at 15 or below, costs. Each older page through `cursor` is 15 posts for 1 credit, and an empty last page is free. Above 15 the deeper lane is metered at 3 credits per post RETURNED: the call holds `limit x 3` up front (the 50 maximum holds 150) and refunds down to what came back. With `include=engagement` the call also holds 1 credit per post of the window (15) and keeps 1 for each post whose view count or display name it filled from a fresh lookup; posts served from the post lookup's cache (10 minutes) are free and the rest is refunded, so the default window costs 16 at most. Beside a `limit` above 15 the deeper rows already carry both fields, so the 15 are refunded in full. With `include=country` the call also holds 2 credits for the account and keeps them only when its declared country is filled from a fresh lookup. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   167
  ]
 },
 "GET tiktok/adlibrary/ad": {
  "credits": 5,
  "desc": "Get a TikTok Ad Library ad",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET tiktok/adlibrary/search": {
  "credits": 5,
  "desc": "Search the TikTok Ad Library",
  "dryRun": true,
  "label": "5-21 (metered): 5 credits for the page. include=ad holds 1 credit per ad, at most 12 (or `limit`), and keeps only the ads filled from a fresh lookup, so a page is at most 17 credits; ads served from cache are free, unfilled ads are refunded, and a repeat within the cache window costs 0. The page is cached for 2 minutes and the per-ad lookups for 30 minutes. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   21
  ]
 },
 "GET tiktok/ads/top": {
  "credits": 1,
  "desc": "Read TikTok's Creative Center Top Ads board: the best-performing ads in a market, ranked by CTR, impressions or engagement. Metered: 1 credit per ad returned, minimum 10",
  "dryRun": false,
  "label": "10-400 (metered): 1 credit per ad returned, minimum 10 credits. A limit of 20 holds 20 credits and settles down to the number of ads that actually came back; a filter combination with no board costs nothing. With include=retention, 2 credits per ad that carries a retention curve (minimum 20), and 1 per ad TikTok serves no curve for. With include=total, 1 credit per ad counted on the board, minimum 10 and at most 400: the call holds 400 and settles to the count, and a board with no ads costs nothing.",
  "metered": true,
  "range": [
   10,
   400
  ]
 },
 "GET tiktok/collection/videos": {
  "credits": 1,
  "desc": "List videos in a TikTok collection",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit per page; include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   11
  ]
 },
 "GET tiktok/comment": {
  "credits": 2,
  "desc": "Look up one TikTok comment by URL or id",
  "dryRun": false,
  "label": "2-6 (metered): 2 credits for a standard lookup, 6 with `deep_scan=true`, which keeps paging the thread when the comment is not in the first pages. Reach for deep_scan only after a standard lookup comes back not-found",
  "metered": true,
  "range": [
   2,
   6
  ]
 },
 "GET tiktok/effect/videos": {
  "credits": 1,
  "desc": "List TikTok videos made with an effect",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit per page; include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   11
  ]
 },
 "GET tiktok/effects": {
  "credits": 1,
  "desc": "Get TikTok effects by id",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/hashtag": {
  "credits": 1,
  "desc": "Get TikTok hashtag details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/hashtags/popular": {
  "credits": 1,
  "desc": "Read TikTok's own trending-hashtag board for a market and time window: the overall board plus 15 industry boards. Metered: 2 credits per hashtag returned, minimum 6",
  "dryRun": false,
  "label": "6-96 (metered): 2 credits per hashtag returned, minimum 6. One board is 6 credits. industry=all holds 96 credits (sixteen boards of three) and settles down to the hashtags actually returned, typically 88 to 92. An empty board costs nothing.",
  "metered": true,
  "range": [
   6,
   96
  ]
 },
 "GET tiktok/location/posts": {
  "credits": 1,
  "desc": "List TikTok videos tagged at a place",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit per page; include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   11
  ]
 },
 "GET tiktok/playlist/videos": {
  "credits": 1,
  "desc": "List videos in a TikTok playlist",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit per page; include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   11
  ]
 },
 "GET tiktok/post": {
  "credits": 1,
  "desc": "Get TikTok post details",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit per call; include=exact_counts: +1, kept only when the exact counts come back.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET tiktok/post/comments": {
  "credits": 1,
  "desc": "List TikTok post comments",
  "dryRun": true,
  "label": "1-7 (metered): 1 credit per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   7
  ]
 },
 "GET tiktok/post/transcript": {
  "credits": 10,
  "desc": "Get TikTok video transcript",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET tiktok/profile": {
  "credits": 1,
  "desc": "Get TikTok user profile",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit per call. `include=account` holds 1 more and keeps it only when the account's creation date or posting region comes back, so a call with it is at most 2 credits; a lookup that fails and an account looked up recently (served from cache) are refunded. `include=contacts` costs no extra credits, whatever the contact lookup answers. A call that fails, or a handle that does not exist, costs nothing.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET tiktok/profile/full": {
  "credits": 5,
  "desc": "TikTok profile, recent posts, and computed analytics in one call.",
  "dryRun": false,
  "label": "5-9 (metered): 5 credits for the profile and one page of posts. Each further page asked with `pages` (up to 5 in all) is 1 credit, the price of the posts endpoint's own page, and the pages not read because `posts` was reached, the feed ended or a page failed are refunded",
  "metered": true,
  "range": [
   5,
   9
  ]
 },
 "GET tiktok/profile/playlists": {
  "credits": 1,
  "desc": "List a TikTok account's playlists",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/profile/region": {
  "credits": 1,
  "desc": "Get TikTok profile region",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/profile/videos": {
  "credits": 1,
  "desc": "List TikTok user videos",
  "dryRun": true,
  "label": "1-15 (metered): 1 credit per page. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   15
  ]
 },
 "GET tiktok/search": {
  "credits": 1,
  "desc": "Search TikTok videos by keyword",
  "dryRun": true,
  "label": "1-52 (metered): 1 credit for the page, including any limit of 30 or less. A limit above 30 holds ceil(N/4)+2 credits for the N rows the source fills (60 to 120, rounded up to a multiple of 30), 17 at 60 and 32 at 120, and unfilled slots are refunded. Repeated videos are removed after billing. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 5 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 5 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "range": [
   1,
   52
  ]
 },
 "GET tiktok/search/hashtag": {
  "credits": 1,
  "desc": "Search TikTok by hashtag",
  "dryRun": true,
  "label": "1-15 (metered): 1 credit per page. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   15
  ]
 },
 "GET tiktok/search/locations": {
  "credits": 1,
  "desc": "Search TikTok places",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/search/mentions": {
  "credits": 1,
  "desc": "Search TikTok videos that mention an account",
  "dryRun": false,
  "label": "0-2 (metered): Metered, 0-2 credits: each call reads one page of /v1/tiktok/search (1 credit) and /v1/tiktok/search (1 credit), each billed at that endpoint's own price exactly as a direct call is. A page that failed costs nothing, and a page served from cache is free. Any other page is billed at its price, even when none of its rows carried the mention, and even when it returned no rows while its search reports more pages; data.legs shows each page's charge and data.excluded what was left out. pagination.next_page_credits is the page price of the searches the next cursor still runs.",
  "metered": true,
  "range": [
   0,
   2
  ]
 },
 "GET tiktok/search/music": {
  "credits": 1,
  "desc": "Search TikTok sounds",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/search/suggestions": {
  "credits": 1,
  "desc": "Get TikTok search suggestions",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/search/top": {
  "credits": 1,
  "desc": "TikTok top search results",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit per page; include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   11
  ]
 },
 "GET tiktok/search/users": {
  "credits": 1,
  "desc": "Search TikTok users",
  "dryRun": false,
  "label": "1-100 (metered): 1 credit for the page. include=profile holds 1 credit per row, at most 30 (or `limit`), and keeps only the rows filled from a fresh lookup, so a page is at most 31 credits; rows served from cache are free, unfilled rows are refunded, and a repeat within the cache window costs 0. country= holds 5 credits per requested in-country row (8 by default, at most 20) and keeps only the rows returned, so a miss is 0. The page is cached for 2 minutes and the per-account lookups for 15 minutes. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   100
  ]
 },
 "GET tiktok/similar": {
  "credits": 5,
  "desc": "List similar TikTok accounts",
  "dryRun": false,
  "label": "5 credits a call. An empty list is refunded, an unknown handle is a free 404, and the list is cached for 15 minutes, so a repeat within that window costs 0.",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET tiktok/song": {
  "credits": 1,
  "desc": "Get TikTok song details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/song/videos": {
  "credits": 1,
  "desc": "List TikTok videos using a song",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit per page; include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   11
  ]
 },
 "GET tiktok/trending": {
  "credits": 5,
  "desc": "Get TikTok trending feed",
  "dryRun": false,
  "label": "5-15 (metered): 5 credits per page; include=exact_counts: +1 a row made exact (max 10).",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   15
  ]
 },
 "GET tiktok/user/audience": {
  "credits": 5,
  "desc": "Get TikTok user audience demographics",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET tiktok/user/followers": {
  "credits": 1,
  "desc": "List TikTok user followers",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/user/following": {
  "credits": 1,
  "desc": "List TikTok user following",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/user/liked": {
  "credits": 1,
  "desc": "List the videos a TikTok account has liked",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit per page; include=exact_counts: +1 a row made exact (max 10). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   11
  ]
 },
 "GET tiktok/user/live": {
  "credits": 1,
  "desc": "Get TikTok user live stream",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktok/video/comment/replies": {
  "credits": 1,
  "desc": "List TikTok comment replies",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET tiktok/video/screen-text": {
  "credits": 5,
  "desc": "Get TikTok video on-screen text",
  "dryRun": false,
  "label": "5-10 (metered): 5 credits a call, the same for a video's cover or a photo post page of 10 slides. 10 credits with `frames=all` on a video; when the post is a photo post, or the video cannot be read and the cover is read instead, the call costs 5 and the response says so in `warnings`. Refunded when the post cannot be found, when nothing on it could be read, or when a parameter does not fit the post (a `slide_offset` past the last slide or on a video, a video over 180 seconds with `frames=all`).",
  "metered": true,
  "range": [
   5,
   10
  ]
 },
 "GET tiktok/videos/popular": {
  "credits": 1,
  "desc": "Read TikTok's own Top Videos board for the US, Japan, Vietnam, Thailand or Indonesia. Metered: 25 credits per board plus 1 per video returned",
  "dryRun": false,
  "label": "26-45 (metered): 25 credits per board plus 1 credit per video returned. The default limit of 20 holds 45 credits and settles to the videos actually returned; an empty board costs nothing.",
  "metered": true,
  "range": [
   26,
   45
  ]
 },
 "GET tiktokshop/affiliates/search": {
  "credits": 10,
  "desc": "Find TikTok Shop affiliate creators by sales, ranked by GMV, growth or followers. 107 credits per creator returned",
  "dryRun": false,
  "label": "0-2675 (metered): 107 credits per creator returned. The call holds limit x 107 (1,070 at the default limit of 10) and refunds every creator not returned; an answer with no creators costs nothing",
  "metered": true,
  "range": [
   0,
   2675
  ]
 },
 "GET tiktokshop/affiliates/similar": {
  "credits": 10,
  "desc": "Find TikTok Shop affiliates who promote products like yours. 107 credits per creator returned",
  "dryRun": false,
  "label": "0-2675 (metered): 107 credits per creator returned. The call holds limit x 107 (1,070 at the default limit of 10) and refunds every creator not returned; an answer with no creators costs nothing",
  "metered": true,
  "range": [
   0,
   2675
  ]
 },
 "GET tiktokshop/product": {
  "credits": 1,
  "desc": "Get TikTok Shop product details",
  "dryRun": false,
  "label": "1-4 (metered): 1 credit for the product. include=details holds 3 more and keeps them only when it fills a description the plain call lacked, refunding them otherwise, so a hydrated call is at most 4 credits; a SEA product, which carries its description already, settles at 1. Product lookups are cached.",
  "metered": true,
  "range": [
   1,
   4
  ]
 },
 "GET tiktokshop/product/affiliates": {
  "credits": 10,
  "desc": "Find the TikTok creators who promote a TikTok Shop product. 107 credits per creator returned",
  "dryRun": false,
  "label": "0-2675 (metered): 107 credits per creator returned. The call holds limit x 107 (1,070 at the default limit of 10) and refunds every creator not returned; an answer with no creators costs nothing",
  "metered": true,
  "range": [
   0,
   2675
  ]
 },
 "GET tiktokshop/product/reviews": {
  "credits": 1,
  "desc": "List TikTok Shop product reviews",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET tiktokshop/products": {
  "credits": 1,
  "desc": "List TikTok Shop products",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktokshop/sales": {
  "credits": 1,
  "desc": "TikTok Shop units sold and estimated sales per market",
  "dryRun": false,
  "label": "0-8 (metered): Metered, 0-8 credits: each market is one /v1/tiktokshop/search page billed at that endpoint's own price (1 credit), exactly as a direct call is billed. A market whose page found nothing or failed costs nothing, and a page served from cache is free. data.regions[].credits shows each market's charge and credits_used the total.",
  "metered": true,
  "range": [
   0,
   8
  ]
 },
 "GET tiktokshop/search": {
  "credits": 1,
  "desc": "Search TikTok Shop products",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tiktokshop/shop/affiliates": {
  "credits": 10,
  "desc": "Find the TikTok creators who promote a TikTok Shop shop's products. 107 credits per creator returned",
  "dryRun": false,
  "label": "0-2675 (metered): 107 credits per creator returned. The call holds limit x 107 (1,070 at the default limit of 10) and refunds every creator not returned; an answer with no creators costs nothing",
  "metered": true,
  "range": [
   0,
   2675
  ]
 },
 "GET tiktokshop/user/sales": {
  "credits": 36,
  "desc": "Get a TikTok creator's TikTok Shop sales: GMV for 7, 30 and 90 days and lifetime, growth, units sold, GMV per 1,000 views and the products they promote. 36 credits, charged only when the creator has sales figures",
  "dryRun": false,
  "label": "36 (override; tier premium)",
  "metered": false,
  "range": [
   36,
   36
  ]
 },
 "GET tiktokshop/user/showcase": {
  "credits": 1,
  "desc": "List TikTok user showcase products",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/attraction": {
  "credits": 1,
  "desc": "Get a TripAdvisor attraction",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/attraction/reviews": {
  "credits": 1,
  "desc": "Get TripAdvisor reviews for an attraction",
  "dryRun": true,
  "label": "1-11 (metered): 1 credit for up to 40 reviews. Above 40 (up to 500), 1 credit per started 80 reviews returned: the hold is set by `depth` and refunded down to the reviews that came back, so a place with 50 reviews costs 1 at any depth. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "range": [
   1,
   11
  ]
 },
 "GET tripadvisor/attractions": {
  "credits": 1,
  "desc": "Search TripAdvisor attractions and things to do",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/autocomplete": {
  "credits": 1,
  "desc": "Autocomplete TripAdvisor places",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/cruise": {
  "credits": 1,
  "desc": "Get a TripAdvisor cruise ship",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/cruise/reviews": {
  "credits": 1,
  "desc": "Get TripAdvisor reviews for a cruise ship",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET tripadvisor/experience-types": {
  "credits": 1,
  "desc": "List TripAdvisor experience types for a destination",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/hotel": {
  "credits": 1,
  "desc": "Get a TripAdvisor hotel",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/hotels": {
  "credits": 1,
  "desc": "Search TripAdvisor hotels",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/place": {
  "credits": 1,
  "desc": "Get a TripAdvisor place by URL",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/restaurant": {
  "credits": 1,
  "desc": "Get a TripAdvisor restaurant",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/restaurant/reviews": {
  "credits": 1,
  "desc": "Get TripAdvisor reviews for a restaurant",
  "dryRun": true,
  "label": "1-11 (metered): 1 credit for up to 40 reviews. Above 40 (up to 500), 1 credit per started 80 reviews returned: the hold is set by `depth` and refunded down to the reviews that came back, so a place with 50 reviews costs 1 at any depth. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "range": [
   1,
   11
  ]
 },
 "GET tripadvisor/restaurants": {
  "credits": 1,
  "desc": "Search TripAdvisor restaurants",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET tripadvisor/reviews": {
  "credits": 1,
  "desc": "Get TripAdvisor reviews for a place",
  "dryRun": true,
  "label": "1-11 (metered): 1 credit for up to 40 reviews. Above 40 (up to 500), 1 credit per started 80 reviews returned: the hold is set by `depth` and refunded down to the reviews that came back, so a place with 50 reviews costs 1 at any depth. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "range": [
   1,
   11
  ]
 },
 "GET tripadvisor/search": {
  "credits": 1,
  "desc": "Search TripAdvisor businesses & places",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET trustpilot/business-search": {
  "credits": 1,
  "desc": "Search Trustpilot businesses",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET trustpilot/reviews": {
  "credits": 5,
  "desc": "Get Trustpilot reviews for a business",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET truthsocial/post": {
  "credits": 1,
  "desc": "Get Truth Social post details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET truthsocial/profile": {
  "credits": 1,
  "desc": "Get Truth Social user profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET truthsocial/user/posts": {
  "credits": 1,
  "desc": "List Truth Social user posts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitch/clip": {
  "credits": 1,
  "desc": "Get Twitch clip details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitch/profile": {
  "credits": 1,
  "desc": "Get Twitch streamer profile",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitch/user/schedule": {
  "credits": 1,
  "desc": "Get a Twitch user's stream schedule",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitch/user/videos": {
  "credits": 1,
  "desc": "List a Twitch user's videos",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/ai-search": {
  "credits": 5,
  "desc": "AI-powered X (Twitter) search via xAI Grok",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET twitter/article": {
  "credits": 1,
  "desc": "Get an X Article's full text",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/community": {
  "credits": 1,
  "desc": "Get Twitter community details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/community/members": {
  "credits": 4,
  "desc": "List the members of an X community",
  "dryRun": false,
  "label": "0-4 (metered): Up to 4 credits a page of 20 accounts, held up front and settled to the accounts returned (7 accounts cost 2 credits, 1 costs 1); an empty page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   0,
   4
  ]
 },
 "GET twitter/community/moderators": {
  "credits": 4,
  "desc": "List the moderators of an X community",
  "dryRun": false,
  "label": "0-4 (metered): Up to 4 credits a page of 20 accounts, held up front and settled to the accounts returned (7 accounts cost 2 credits, 1 costs 1); an empty page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   0,
   4
  ]
 },
 "GET twitter/community/tweets": {
  "credits": 1,
  "desc": "List Twitter community tweets",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/list/followers": {
  "credits": 4,
  "desc": "List the followers of an X list",
  "dryRun": false,
  "label": "0-4 (metered): Up to 4 credits a page of 20 accounts, held up front and settled to the accounts returned (7 accounts cost 2 credits, 1 costs 1); an empty page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   0,
   4
  ]
 },
 "GET twitter/list/members": {
  "credits": 4,
  "desc": "List the members of an X list",
  "dryRun": false,
  "label": "0-4 (metered): Up to 4 credits a page of 20 accounts, held up front and settled to the accounts returned (7 accounts cost 2 credits, 1 costs 1); an empty page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   0,
   4
  ]
 },
 "GET twitter/list/tweets": {
  "credits": 3,
  "desc": "List the posts of an X list's timeline",
  "dryRun": false,
  "label": "0-3 (metered): Up to 3 credits a page of 20 posts, held up front and settled to the posts returned (7 posts cost 1 credit); an empty page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   0,
   3
  ]
 },
 "GET twitter/profile": {
  "credits": 1,
  "desc": "Get Twitter user profile",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit per call. `include=details` adds 1 credit, refunded when the account could not be looked up. `include=contacts` costs no extra credits, whatever the contact lookup answers. A call that fails, or a handle that does not exist, costs nothing.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET twitter/profile/about": {
  "credits": 2,
  "desc": "Get a Twitter account's About details",
  "dryRun": false,
  "label": "2 (override; tier standard)",
  "metered": false,
  "range": [
   2,
   2
  ]
 },
 "GET twitter/profile/full": {
  "credits": 5,
  "desc": "X (Twitter) profile, recent posts, and computed analytics in one call.",
  "dryRun": false,
  "label": "5-9 (metered): 5 credits for the profile and one page of posts. Each further page asked with `pages` (up to 5 in all) is 1 credit, the price of the posts endpoint's own page, and the pages not read because `posts` was reached, the feed ended or a page failed are refunded",
  "metered": true,
  "range": [
   5,
   9
  ]
 },
 "GET twitter/search/hashtag": {
  "credits": 1,
  "desc": "Search X (Twitter) posts carrying a hashtag",
  "dryRun": false,
  "label": "0-1 (metered): Metered, 0-1 credits: each call reads one page of /v1/twitter/search/tweets (1 credit), each billed at that endpoint's own price exactly as a direct call is. A page that failed costs nothing, and a page served from cache is free. Any other page is billed at its price, even when none of its rows carried the hashtag, and even when it returned no rows while its search reports more pages; data.legs shows each page's charge and data.excluded what was left out. pagination.next_page_credits is the page price of the searches the next cursor still runs.",
  "metered": true,
  "range": [
   0,
   1
  ]
 },
 "GET twitter/search/mentions": {
  "credits": 1,
  "desc": "Search X (Twitter) posts that mention an account",
  "dryRun": false,
  "label": "0-1 (metered): Metered, 0-1 credits: each call reads one page of /v1/twitter/search/tweets (1 credit), each billed at that endpoint's own price exactly as a direct call is. A page that failed costs nothing, and a page served from cache is free. Any other page is billed at its price, even when none of its rows carried the mention, and even when it returned no rows while its search reports more pages; data.legs shows each page's charge and data.excluded what was left out. pagination.next_page_credits is the page price of the searches the next cursor still runs.",
  "metered": true,
  "range": [
   0,
   1
  ]
 },
 "GET twitter/search/tweets": {
  "credits": 1,
  "desc": "Search Twitter tweets",
  "dryRun": true,
  "label": "1-9 (metered): 1 credit per page. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   9
  ]
 },
 "GET twitter/search/users": {
  "credits": 1,
  "desc": "Search Twitter users",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/trends": {
  "credits": 1,
  "desc": "Get what is trending on X for a country or place",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/tweet": {
  "credits": 1,
  "desc": "Get Twitter tweet details",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/tweet/quotes": {
  "credits": 1,
  "desc": "List the X (Twitter) posts that quote a post",
  "dryRun": false,
  "label": "0-1 (metered): Metered, 0-1 credits: each call reads one page of /v1/twitter/search/tweets (1 credit), each billed at that endpoint's own price exactly as a direct call is. A page that failed costs nothing, and a page served from cache is free. A page of posts that do not quote this post is free too. Any other page is billed at its price, even when it returned no rows while its search reports more pages; data.legs shows each page's charge and data.excluded what was left out. pagination.next_page_credits is the page price of the searches the next cursor still runs.",
  "metered": true,
  "range": [
   0,
   1
  ]
 },
 "GET twitter/tweet/replies": {
  "credits": 1,
  "desc": "List Twitter tweet replies",
  "dryRun": true,
  "label": "1-6 (metered): 1 credit per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   6
  ]
 },
 "GET twitter/tweet/retweeters": {
  "credits": 1,
  "desc": "List Twitter tweet retweeters",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/tweet/thread": {
  "credits": 1,
  "desc": "Get an X thread in order from any post in it",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/tweet/transcript": {
  "credits": 10,
  "desc": "Get Twitter video transcript",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET twitter/user/followers": {
  "credits": 1,
  "desc": "List Twitter user followers",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit a page, 2 with include=verified (refunded when the page could not be matched). With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET twitter/user/following": {
  "credits": 1,
  "desc": "List Twitter user following",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/user/media": {
  "credits": 1,
  "desc": "List Twitter user media tweets",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/user/replies": {
  "credits": 1,
  "desc": "List the replies an X account wrote to other people",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET twitter/user/tweets": {
  "credits": 1,
  "desc": "List Twitter user tweets",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET us_congress_trades/members": {
  "credits": 1,
  "desc": "List members of Congress who have disclosed trades",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/politician": {
  "credits": 1,
  "desc": "Get a politician's trading summary",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/politician/trades": {
  "credits": 1,
  "desc": "List trades for one politician",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/state/trades": {
  "credits": 1,
  "desc": "List trades from a state's congressional delegation",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats": {
  "credits": 1,
  "desc": "Dataset summary",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats/buy-sell": {
  "credits": 1,
  "desc": "Congressional buy vs sell ratio",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats/issuers": {
  "credits": 1,
  "desc": "Most-traded issuers in Congress",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats/party": {
  "credits": 1,
  "desc": "Compare trade counts by party",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats/politicians": {
  "credits": 1,
  "desc": "Most-active congressional traders",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats/reporting-gaps": {
  "credits": 1,
  "desc": "Politicians ranked by late STOCK Act filings",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats/sectors": {
  "credits": 1,
  "desc": "Trade counts by industry sector",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats/tickers": {
  "credits": 1,
  "desc": "Most-traded tickers in Congress",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats/unusual": {
  "credits": 1,
  "desc": "Tickers with unusual congressional activity",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/stats/volume": {
  "credits": 1,
  "desc": "Congressional trade volume over time",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/ticker": {
  "credits": 1,
  "desc": "Get congressional trading stats for a ticker",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/ticker/trades": {
  "credits": 1,
  "desc": "List congressional trades for a ticker",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/trades": {
  "credits": 1,
  "desc": "Search US Congress stock trades",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/trades/latest": {
  "credits": 1,
  "desc": "Latest US Congress trades (48 hours)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET us_congress_trades/trades/recent": {
  "credits": 1,
  "desc": "Recent US Congress trades (7 days)",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET utility/ai-detection": {
  "credits": 1,
  "desc": "Check how likely a text was written by AI",
  "dryRun": false,
  "label": "1 credit per text. A call that cannot be scored right now (503) is not charged.",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET utility/capabilities": {
  "credits": 0,
  "desc": "List the parameters that work across endpoints",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/docs-search": {
  "credits": 0,
  "desc": "Search the docs",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/endpoint": {
  "credits": 0,
  "desc": "How to use any endpoint",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/endpoints": {
  "credits": 0,
  "desc": "List every available endpoint",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/estimate": {
  "credits": 0,
  "desc": "Quote the credit cost of a call or a plan",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/explain-error": {
  "credits": 0,
  "desc": "Explain a failed API response",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/find": {
  "credits": 0,
  "desc": "Find the endpoint for a task",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/llms": {
  "credits": 0,
  "desc": "AI-agent context payload",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/plan": {
  "credits": 0,
  "desc": "Plan the calls for a job",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/quickstart": {
  "credits": 0,
  "desc": "Get started in one call",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/recipes": {
  "credits": 0,
  "desc": "List task recipes with their cost",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET utility/resolve": {
  "credits": 0,
  "desc": "Identify a URL, handle or id",
  "dryRun": false,
  "label": "Free (0 credits)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET walmart/category": {
  "credits": 5,
  "desc": "Browse Walmart products in a category",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET walmart/offers": {
  "credits": 5,
  "desc": "Get every seller offering a Walmart product",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET walmart/product": {
  "credits": 5,
  "desc": "Get a Walmart product by id",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET walmart/reviews": {
  "credits": 5,
  "desc": "Get Walmart product reviews",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET walmart/search": {
  "credits": 5,
  "desc": "Search Walmart products by keyword",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET wayfair/product": {
  "credits": 5,
  "desc": "Get a Wayfair product by SKU",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET wayfair/reviews": {
  "credits": 5,
  "desc": "Get Wayfair product reviews",
  "dryRun": true,
  "label": "5-9 (metered): 5 credits per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 5,
  "range": [
   5,
   9
  ]
 },
 "GET wayfair/search": {
  "credits": 5,
  "desc": "Search Wayfair products",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET web/extract": {
  "credits": 5,
  "desc": "Extract structured data from a web page",
  "dryRun": false,
  "label": "5 (metered): A flat 5 credits. It runs through the metered pricer for consistency with the rest of the web surface, but nothing in your query changes the charge",
  "metered": true,
  "range": [
   5,
   5
  ]
 },
 "GET web/jobs": {
  "credits": 0,
  "desc": "List async web jobs",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET web/jobs/{job_id}": {
  "credits": 0,
  "desc": "Get an async web job",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET web/map": {
  "credits": 1,
  "desc": "Map URLs on a site",
  "dryRun": false,
  "label": "1 (override; tier standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET web/monitors": {
  "credits": 0,
  "desc": "List web monitors",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET web/monitors/{monitor_id}": {
  "credits": 0,
  "desc": "Get a web monitor",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET web/monitors/{monitor_id}/checks": {
  "credits": 0,
  "desc": "List web monitor checks",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET web/scrape": {
  "credits": 1,
  "desc": "Scrape a web page",
  "dryRun": false,
  "label": "1-5 (metered): 1 credit for a standard scrape. `proxy=auto`, `proxy=enhanced` and `pdf_parse=true` hold 5 credits and settle to what the fetch actually used, so a page a plain request could read still costs 1. Nothing else moves the price: screenshots, tag filters, `wait_for` and a mobile viewport are included. A page that comes back as the site's own block or error page (HTTP 400 or more), a CAPTCHA, a sign-in wall or an empty shell is returned with `page_state` saying so and a `_warnings` line, and is not charged. When the page scrapers cannot open a LinkedIn, Instagram, Facebook, Reddit, TikTok, YouTube, X or Threads profile or post, the page is read through that platform's own endpoint and costs that endpoint's price instead: 5 credits for a LinkedIn profile, company page or post, 1 credit for the others. The scrape's own charge is refunded to 0, so you pay the platform price once, and Activity Logs show the platform call as its own row",
  "metered": true,
  "range": [
   1,
   5
  ]
 },
 "GET web/search": {
  "credits": 2,
  "desc": "Search the web",
  "dryRun": false,
  "label": "2-120 (metered): 2 credits per 10 results, so `limit` up to 10 costs 2, 11-20 costs 4, and the 100 maximum costs 20. `include_content=true` adds 1 credit per result, because it scrapes each result page as well as reading the SERP row - that is what takes a 100-result content search to the 120-credit ceiling. The hold settles down to the work actually done",
  "metered": true,
  "range": [
   2,
   120
  ]
 },
 "GET web/search/news": {
  "credits": 7,
  "desc": "Search news articles by meaning",
  "dryRun": false,
  "label": "4-102 (metered): 7 credits for up to 10 results (4 with mode=fast, 12 with mode=deep), then 1 credit for each result above 10. The hold is on limit; you pay for the results returned, and an empty answer costs 0.",
  "metered": true,
  "range": [
   4,
   102
  ]
 },
 "GET web/search/semantic": {
  "credits": 7,
  "desc": "Search the web by meaning",
  "dryRun": false,
  "label": "4-102 (metered): 7 credits for up to 10 results (4 with mode=fast, 12 with mode=deep), then 1 credit for each result above 10. The hold is on limit; you pay for the results returned, and an empty answer costs 0.",
  "metered": true,
  "range": [
   4,
   102
  ]
 },
 "GET web/sessions": {
  "credits": 0,
  "desc": "List interactive web sessions",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET web/sessions/{session_id}": {
  "credits": 0,
  "desc": "Get an interactive web session",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "GET web/similar": {
  "credits": 4,
  "desc": "Find pages similar to a URL",
  "dryRun": false,
  "label": "4-94 (metered): 4 credits for up to 10 results, then 1 credit for each result above 10. The hold is on limit; you pay for the results returned, and an empty answer costs 0.",
  "metered": true,
  "range": [
   4,
   94
  ]
 },
 "GET weibo/comment/replies": {
  "credits": 5,
  "desc": "List the replies to a Weibo comment",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET weibo/post": {
  "credits": 1,
  "desc": "Get a Weibo post",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET weibo/post/comments": {
  "credits": 5,
  "desc": "List the comments on a Weibo post",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET weibo/profile": {
  "credits": 1,
  "desc": "Get a Weibo account",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET weibo/profile/posts": {
  "credits": 5,
  "desc": "List a Weibo account's posts",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET weibo/search": {
  "credits": 5,
  "desc": "Search Weibo posts, back through time",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET weibo/search/users": {
  "credits": 5,
  "desc": "Search Weibo accounts",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET weibo/trending": {
  "credits": 5,
  "desc": "Get the Weibo hot-search list",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET wikipedia/article": {
  "credits": 1,
  "desc": "Get a Wikipedia article as plain text",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET wikipedia/search": {
  "credits": 1,
  "desc": "Search Wikipedia articles",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET xiaohongshu/post": {
  "credits": 5,
  "desc": "Get a Xiaohongshu note",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET xiaohongshu/post/comments": {
  "credits": 5,
  "desc": "Get Xiaohongshu note comments",
  "dryRun": false,
  "label": "5-100 (metered): 5 credits per row RETURNED. The call holds `limit x 5` up front and settles down to the rows actually delivered. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   100
  ]
 },
 "GET xiaohongshu/profile": {
  "credits": 5,
  "desc": "Get a Xiaohongshu creator",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET xiaohongshu/profile/posts": {
  "credits": 5,
  "desc": "List a Xiaohongshu creator's notes",
  "dryRun": false,
  "label": "5-100 (metered): 5 credits per row RETURNED. The call holds `limit x 5` up front and settles down to the rows actually delivered. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   100
  ]
 },
 "GET xiaohongshu/search": {
  "credits": 5,
  "desc": "Search Xiaohongshu notes",
  "dryRun": false,
  "label": "5-100 (metered): 5 credits per row RETURNED. The call holds `limit x 5` up front and settles down to the rows actually delivered. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   5,
   100
  ]
 },
 "GET xiaohongshu/trending": {
  "credits": 5,
  "desc": "Get the Xiaohongshu hot search board",
  "dryRun": false,
  "label": "5-100 (metered): 5 credits per row RETURNED. The call holds `limit x 5` up front and settles down to the rows actually delivered.",
  "metered": true,
  "range": [
   5,
   100
  ]
 },
 "GET yahoo/search": {
  "credits": 1,
  "desc": "Search the web with Yahoo",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET yandex/images": {
  "credits": 1,
  "desc": "Search Yandex Images",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET yandex/search": {
  "credits": 1,
  "desc": "Search the web with Yandex",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET yelp/business/info": {
  "credits": 1,
  "desc": "Get a Yelp business by id, alias or URL",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET yelp/business/reviews": {
  "credits": 1,
  "desc": "Get Yelp reviews for a business",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page. The default labels (sentiment, issue) are free. label=reports, incentivized or injection holds 4 extra credits and refunds down to 1 credit per started 25 reviews that were newly judged (the first 100 reviews of a page are judged): reviews already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET yelp/search": {
  "credits": 1,
  "desc": "Search Yelp businesses",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET yelp/search/full": {
  "credits": 1,
  "desc": "Search Yelp businesses with full cards",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET youtube/channel": {
  "credits": 1,
  "desc": "Get YouTube channel info",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET youtube/channel/about": {
  "credits": 25,
  "desc": "Get a YouTube channel's contact email and country. Try the 1-credit youtube/channel first: it already carries the email for some channels, and you are charged here only when an address is returned. An address behind the View email address button takes minutes to read, and the call does not wait for it: until it is read, the call answers a free 503, so retry after its Retry-After seconds",
  "dryRun": false,
  "label": "25 (override; tier premium)",
  "metered": false,
  "range": [
   25,
   25
  ]
 },
 "GET youtube/channel/community-posts": {
  "credits": 1,
  "desc": "List a YouTube channel's community posts",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit for the page. include=channel adds 1 credit for the single channel lookup the page shares, refunded if the channel could not be read and free when it was looked up recently. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET youtube/channel/lives": {
  "credits": 1,
  "desc": "List a YouTube channel's live streams",
  "dryRun": false,
  "label": "1-7 (metered): 1 credit for the page. include=engagement adds 1 credit per distinct stream filled, at most 5 per page; include=channel adds 1 credit for the single channel lookup the page shares. Anything that could not be filled is refunded, so a page with both is at most 7 credits, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   7
  ]
 },
 "GET youtube/channel/playlists": {
  "credits": 1,
  "desc": "List a YouTube channel's playlists",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET youtube/channel/podcasts": {
  "credits": 1,
  "desc": "List a YouTube channel's podcasts",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET youtube/channel/search": {
  "credits": 1,
  "desc": "Search inside one YouTube channel",
  "dryRun": false,
  "label": "1-7 (metered): 1 credit for the page. include=engagement adds 1 credit per distinct video filled, at most 5 per page; include=channel adds 1 credit. Anything that could not be filled is refunded. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   7
  ]
 },
 "GET youtube/channel/shorts": {
  "credits": 1,
  "desc": "List YouTube channel shorts",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit for the page. include=channel adds 1 credit for the single channel lookup the page shares, refunded if the channel could not be read and free when it was looked up recently. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET youtube/channel/videos": {
  "credits": 1,
  "desc": "List YouTube channel videos",
  "dryRun": false,
  "label": "1-2 (metered): 1 credit for the page. include=channel adds 1 credit for the single channel lookup the page shares, refunded if the channel could not be read and free when it was looked up recently. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   2
  ]
 },
 "GET youtube/community-post": {
  "credits": 1,
  "desc": "Get YouTube community post",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET youtube/playlist": {
  "credits": 1,
  "desc": "Get YouTube playlist",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit for the page. include=engagement and include=channel each add 1 credit per distinct video or channel filled, at most 5 per join on a page of up to 50 rows, so a page with both is at most 11 credits; ids that could not be filled are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   11
  ]
 },
 "GET youtube/playlist/items": {
  "credits": 1,
  "desc": "List the videos in a YouTube playlist",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit for the page. include=engagement and include=channel each add 1 credit per distinct video or channel filled, at most 5 per join on a page of up to 50 rows, so a page with both is at most 11 credits; ids that could not be filled are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   11
  ]
 },
 "GET youtube/profile/full": {
  "credits": 5,
  "desc": "YouTube profile, recent posts, and computed analytics in one call.",
  "dryRun": false,
  "label": "5-9 (metered): 5 credits for the profile and one page of posts. Each further page asked with `pages` (up to 5 in all) is 1 credit, the price of the posts endpoint's own page, and the pages not read because `posts` was reached, the feed ended or a page failed are refunded",
  "metered": true,
  "range": [
   5,
   9
  ]
 },
 "GET youtube/search": {
  "credits": 1,
  "desc": "Search YouTube",
  "dryRun": true,
  "label": "1-19 (metered): 1 credit for the page. include=engagement and include=channel each add 1 credit per distinct video or channel filled, at most 5 per join on a page of up to 50 rows, so a page with both is at most 11 credits; ids that could not be filled are refunded, and a repeat of the same call within the cache window costs 0. Relevance against your query (by default, or with relevance=) is free. Adding relevant_to= holds 4 extra credits and refunds down to 1 credit per started 25 rows that were newly judged: rows already judged for the same topic are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. The default labels (sponsored, intent, niche) are free. label=mention, quality, ai_style, ai_written, injection, or label=intent with offer=, holds 4 extra credits and refunds down to 1 credit per started 25 posts that were newly judged: posts already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "range": [
   1,
   19
  ]
 },
 "GET youtube/search/advanced": {
  "credits": 1,
  "desc": "Advanced YouTube video search",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit for the search page. `includeExtras=true` adds a flat 5 credits for the single hydration call that fills view, like and comment counts and `duration_seconds` on the whole page. The increment never repeats: the page caps at 50 results, which one hydration call covers, so a hydrated page of 50 costs 6 credits and so does a hydrated page of 5. include=channel adds 1 credit per distinct channel filled, at most 5 per page, with channels that could not be read refunded, so a page with both is at most 11. `creator_country` adds nothing: each of its pages is priced as one search page, also when `include=channel` runs the region-ranked search beside the city one, and the channels a row drop removes were still looked up, so they stay billed. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "range": [
   1,
   11
  ]
 },
 "GET youtube/search/hashtag": {
  "credits": 1,
  "desc": "Search YouTube by hashtag",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit for the page. include=engagement and include=channel each add 1 credit per distinct video or channel filled, at most 5 per join on a page of up to 50 rows, so a page with both is at most 11 credits; ids that could not be filled are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total. With `seen`, a page's price falls with its share of rows you already received under that id; credits for joined data (`include=`) are never discounted.",
  "metered": true,
  "range": [
   1,
   11
  ]
 },
 "GET youtube/search/suggestions": {
  "credits": 1,
  "desc": "Get YouTube search suggestions",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET youtube/shorts/trending": {
  "credits": 5,
  "desc": "Get trending YouTube shorts",
  "dryRun": false,
  "label": "5-15 (metered): 5 credits for the feed. include=channel adds 1 credit per distinct channel filled, at most 5 per 50 channels (the feed carries about 70, so at most 10); channels that could not be read are refunded, and a repeat of the same call within the cache window costs 0.",
  "metered": true,
  "range": [
   5,
   15
  ]
 },
 "GET youtube/video": {
  "credits": 1,
  "desc": "Get YouTube video details",
  "dryRun": false,
  "label": "1-3 (metered): 1 credit for the video. include=availability and include=details each hold 1 more and keep it only when their block comes back, so a call with both is at most 3 credits; a lookup that fails and a video looked up recently (served from cache) are refunded.",
  "metered": true,
  "range": [
   1,
   3
  ]
 },
 "GET youtube/video/audio": {
  "credits": 5,
  "desc": "Get a YouTube video's audio file streams",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET youtube/video/comment/replies": {
  "credits": 1,
  "desc": "List YouTube comment replies",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET youtube/video/comments": {
  "credits": 1,
  "desc": "List YouTube video comments",
  "dryRun": true,
  "label": "1-5 (metered): 1 credit per page, with the default labels (sentiment, question, purchase_intent, complaint) included free. label=spam, toxic or low_quality holds 4 extra credits and refunds down to 1 credit per started 25 comments that were newly judged: comments already labelled are free, a page where nothing could be judged refunds the whole extra, and a cached page is free. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   5
  ]
 },
 "GET youtube/video/files": {
  "credits": 5,
  "desc": "Get a YouTube video's video file streams",
  "dryRun": false,
  "label": "5 (advanced)",
  "metered": false,
  "range": [
   5,
   5
  ]
 },
 "GET youtube/video/related": {
  "credits": 1,
  "desc": "Get videos related to a YouTube video",
  "dryRun": false,
  "label": "1-11 (metered): 1 credit for the page. include=engagement and include=channel each add 1 credit per distinct video or channel filled, at most 5 per join on a page of up to 50 rows, so a page with both is at most 11 credits; ids that could not be filled are refunded, and a repeat of the same call within the cache window costs 0.",
  "metered": true,
  "range": [
   1,
   11
  ]
 },
 "GET youtube/video/sponsors": {
  "credits": 10,
  "desc": "Detect sponsors of a YouTube video",
  "dryRun": false,
  "label": "10 (premium)",
  "metered": false,
  "range": [
   10,
   10
  ]
 },
 "GET youtube/video/subtitles": {
  "credits": 1,
  "desc": "Get a YouTube video's subtitle files",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET youtube/video/thumbnails": {
  "credits": 1,
  "desc": "Get a YouTube video's thumbnail files",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET youtube/video/transcript": {
  "credits": 3,
  "desc": "Get YouTube video transcript",
  "dryRun": false,
  "label": "3 (override; tier standard)",
  "metered": false,
  "range": [
   3,
   3
  ]
 },
 "GET youtube/videos/trending": {
  "credits": 1,
  "desc": "Get trending YouTube videos",
  "dryRun": false,
  "label": "1-6 (metered): 1 credit for the page. include=channel adds 1 credit per distinct channel filled, at most 5 per 50 channels; channels that could not be read are refunded, and a repeat of the same call within the cache window costs 0. With `max_pages`, `max_items` or `max_credits`, each page walked is billed at this price (a cached page is free), and `max_credits` caps the total.",
  "metered": true,
  "range": [
   1,
   6
  ]
 },
 "GET zillow/locations": {
  "credits": 1,
  "desc": "Look up Zillow regions and addresses",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET zillow/property": {
  "credits": 1,
  "desc": "Get a Zillow home with its price and tax history",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "GET zillow/search": {
  "credits": 1,
  "desc": "Search Zillow listings",
  "dryRun": false,
  "label": "1 (standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "PATCH web/monitors/{monitor_id}": {
  "credits": 0,
  "desc": "Update a web monitor",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "POST google/business/reviews/history": {
  "credits": 5,
  "desc": "Start a Google Maps review history job",
  "dryRun": false,
  "label": "5-500 (metered): 5 credits per started 100 reviews collected, the same rate as GET /v1/google/business/reviews. Submitting holds the price of `depth` and refunds down to the reviews collected when the job settles; a job that collects none is refunded in full.",
  "metered": true,
  "range": [
   5,
   500
  ]
 },
 "POST prism/comment-lookup": {
  "credits": 2,
  "desc": "Re-check up to 25 known comments in one call: per-item results, failed items refunded.",
  "dryRun": false,
  "label": "2-100 (metered): 2 credits per found TikTok item and 5 per found Instagram item, raised by `deep_scan`. Up to 25 items per call: the whole batch holds at most 100 credits up front and refunds every not_found, errored and deferred item",
  "metered": true,
  "range": [
   2,
   100
  ]
 },
 "POST prism/creators": {
  "credits": 1,
  "desc": "Start a creator search from a JSON body, for handle lists and exclusions too long for a URL; it runs in the background and answers 202 with the run.",
  "dryRun": false,
  "label": "Metered: each search and lookup at its own price; a run spends up to the max_credits you send: Nothing is held when the run starts. Each platform search is billed at that platform's own search price when it runs, only when it returns rows; a profile lookup costs 1 credit (LinkedIn 5), a posts walk the post page's price, and judging 1 credit per started 5 creators per pass. max_credits is required and caps the whole run: the run pauses at it and never overspends. Reading the run is free.",
  "metered": false,
  "range": null
 },
 "POST prism/discover": {
  "credits": 1,
  "desc": "Start a discover run from a JSON body, for groups and lists too long for a URL; it runs in the background and answers 202 with the run.",
  "dryRun": false,
  "label": "Metered: each platform search at its own price; a run spends up to the max_credits you send: Nothing is held when the run starts. Each platform search is billed at that platform's own search price when it runs, only when it returns rows, and judging against a context costs 1 credit per started 15 rows and each label costs 1 credit per started 25 rows. max_credits is required and caps the whole run: the run pauses at it and never overspends. Reading the run is free.",
  "metered": false,
  "range": null
 },
 "POST prism/discover/inputs": {
  "credits": 0,
  "desc": "Store a long author list or exclude list once and reuse it by id.",
  "dryRun": false,
  "label": "Free.",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "POST prism/jobs": {
  "credits": 1,
  "desc": "Run a batch or any GET endpoint as a background job: up to 5,000 profiles or post URLs, or 1,000 calls to one GET.",
  "dryRun": false,
  "label": "The same price per row as the batch endpoint the job runs: prism/profiles (1 credit per profile on most platforms, 5 on LinkedIn, plus its posts pages and comment pages as on prism/profiles) or prism/post-stats (its per-URL price). The call holds the whole job's worst case up front, answered in credits_used on the 202, and refunds every row that is not ok when the job completes. A job of a GET endpoint holds nothing (credits_used 0 on the 202, `billing: per_call`): each item is billed as that GET when it runs, a cached, failed or not-found item costs what the GET would, and `credits_max` on the 202 is the most the job can cost. Reading the job is free.",
  "metered": false,
  "range": null
 },
 "POST prism/post-comments": {
  "credits": 1,
  "desc": "Up to 25 post URLs across platforms → each post's comments in one call, priced per page like the comment endpoints.",
  "dryRun": false,
  "label": "1-2500 (metered): Each post costs what its own comment endpoint charges per page (1 credit on TikTok, YouTube, Facebook, X and Threads; 5 on Instagram, LinkedIn and Reddit), for the pages that came back with comments. The call holds every post at the pages per_post can take and refunds the rest; unsupported, not found, failed and deferred posts cost nothing. With since, a post with no new comment costs nothing",
  "metered": true,
  "range": [
   1,
   2500
  ]
 },
 "POST prism/post-stats": {
  "credits": 1,
  "desc": "Up to 100 mixed-platform post URLs → current engagement per URL, failed URLs refunded.",
  "dryRun": false,
  "label": "1-500 (metered): 1 credit per successful URL on most platforms, 2 on Instagram and 5 on LinkedIn, charged at each URL's own platform rate. Up to 100 URLs per call: the call holds the summed worst case up front (a 100-URL Instagram batch holds 200) and refunds every dead, errored and unsupported URL, so you pay for exactly the rows that returned counts",
  "metered": true,
  "range": [
   1,
   500
  ]
 },
 "POST prism/profiles": {
  "credits": 1,
  "desc": "Up to 50 (platform, handle) pairs → one canonical Author per row, failed handles refunded.",
  "dryRun": false,
  "label": "1-126375 (metered): 1 credit per successful row on most platforms and 5 on LinkedIn, charged at each handle's own platform tier. Up to 50 items per call: the call holds the summed worst case up front and refunds every not_found, unsupported, errored and deferred row. With include: \"posts\" (up to 25 items) a row also costs its post list page, 1 credit (5 on LinkedIn), charged only when that page came back with posts. With posts_limit the call walks the list and charges each page that came back with posts; it holds the most pages the limit can take (10 at most per handle) and refunds the unused ones, and a dry run shows that hold. With include: \"comments\" each selected post's comments cost what that platform's comment endpoint charges per page (1 credit on most platforms, 5 on Instagram, LinkedIn and Reddit), charged only for pages that came back with comments; the call holds comments_top_posts times the pages comments_per_post can take and refunds the rest. With include: \"insights\" (youtube, tiktok and instagram handles only) a row also costs 1 credit when its insights are added, and 35 more for a creator whose contacts come back; a row whose insights are not added costs nothing more, and the call holds 36 credits a handle for them and refunds the rest",
  "metered": true,
  "range": [
   1,
   126375
  ]
 },
 "POST prism/reviews/bulk": {
  "credits": 25,
  "desc": "Start a bulk review history job across many businesses",
  "dryRun": false,
  "label": "1 credit per started 4 pages over the whole job. A page is up to 49 reviews on Yelp, 20 on Tripadvisor, 20 on Google Maps, 25 on the App Store and 199 on Google Play, so 1,000 Google Maps reviews cost 13 credits. Credits are reserved 25 at a time (100 pages) before pages are read, so starting holds 25; the job settles to the pages it read and refunds the rest. A typical business costs about 0.75 credits. A business that cannot be read costs nothing.",
  "metered": false,
  "range": null
 },
 "POST search/everywhere": {
  "credits": 20,
  "desc": "Run a list of universal searches as one background run, or turn a search into a watch that repeats on a schedule and delivers only new rows.",
  "dryRun": false,
  "label": "20 credits per search, each keyword of a group being its own search. Nothing is held when the run starts; each search reserves and bills its own 20 when it runs, and an answer with no row anywhere is free. max_credits is required, except with dry_run or a schedule, whose max_credits_per_run takes its place, and caps the whole run with its quoted extras. A watch fire costs what the same request costs, with no surcharge and no refund for finding nothing new.",
  "metered": false,
  "range": null
 },
 "POST trustpilot/reviews/history": {
  "credits": 1,
  "desc": "Start a Trustpilot review history job",
  "dryRun": false,
  "label": "6-10005 (metered): 1 credit per returned review, plus 5 credits to open. Submitting holds depth plus 5 credits and refunds the unused portion when the job settles.",
  "metered": true,
  "range": [
   6,
   10005
  ]
 },
 "POST web/agent": {
  "credits": 25,
  "desc": "Start an async web agent job",
  "dryRun": false,
  "label": "25 (override; tier premium)",
  "metered": false,
  "range": [
   25,
   25
  ]
 },
 "POST web/batch-scrape": {
  "credits": 1,
  "desc": "Start an async batch scrape",
  "dryRun": false,
  "label": "1 credit per URL submitted, held up front and refunded down to the URLs actually scraped when the job settles",
  "metered": false,
  "range": null
 },
 "POST web/crawl": {
  "credits": 1,
  "desc": "Start an async web crawl",
  "dryRun": false,
  "label": "1-10000 (metered): 1 credit per page crawled. Submitting holds `limit` credits up front (default limit 10, max 10,000) and the unused portion is refunded when the job settles",
  "metered": true,
  "perPage": 1,
  "range": [
   1,
   10000
  ]
 },
 "POST web/lists": {
  "credits": 100,
  "desc": "Start an async list-building job",
  "dryRun": false,
  "label": "12-500 (metered): A flat price by effort: 12 credits (minimal), 25 (low), 100 (medium) or 500 (high), held when the job starts. The whole hold is refunded when the run fails or the list comes back empty.",
  "metered": true,
  "range": [
   12,
   500
  ]
 },
 "POST web/monitors": {
  "credits": 0,
  "desc": "Create a web monitor",
  "dryRun": false,
  "label": "0 credits to create. Each scheduled check then bills its upstream cost plus 1 credit for orchestration, repeating on `cadence_minutes` until you pause or delete the monitor (a 5-minute cadence is 288 checks a day)",
  "metered": false,
  "range": null
 },
 "POST web/parse": {
  "credits": 1,
  "desc": "Parse an uploaded document",
  "dryRun": false,
  "label": "1 (override; tier standard)",
  "metered": false,
  "range": [
   1,
   1
  ]
 },
 "POST web/research": {
  "credits": 25,
  "desc": "Start an async web research job",
  "dryRun": false,
  "label": "12-500 (metered): A flat price by effort: 12 credits (minimal), 25 (low), 100 (medium) or 500 (high), held when the job starts. The whole hold is refunded when the run fails.",
  "metered": true,
  "range": [
   12,
   500
  ]
 },
 "POST web/sessions": {
  "credits": 5,
  "desc": "Create an interactive web session",
  "dryRun": false,
  "label": "20 credits per browser-hour, minimum 5. The hold is taken from `ttl_seconds` when the session is created (60s default = 5, the 3,600s maximum = 20) and settled when it closes",
  "metered": false,
  "range": null
 },
 "POST web/sessions/{session_id}/execute": {
  "credits": 0,
  "desc": "Execute an interaction in a web session",
  "dryRun": false,
  "label": "0 (override; tier standard)",
  "metered": false,
  "range": [
   0,
   0
  ]
 },
 "POST yelp/business/reviews/history": {
  "credits": 1,
  "desc": "Start a Yelp review history job",
  "dryRun": false,
  "label": "1-154 (metered): 1 credit per started 4 pages of up to 49 reviews, at least 1. Submitting holds the most the request can read, set by the request alone: 52 credits for each language asked for (`languages=all`, the default, is held as 3 languages, 154 credits), or less when `max_reviews` is set. The job settles to the pages it read and refunds the rest; a business that cannot be read is refunded in full.",
  "metered": true,
  "range": [
   1,
   154
  ]
 },
 "POST youtube/channels": {
  "credits": 5,
  "desc": "Batch get YouTube channel details (up to 1000)",
  "dryRun": false,
  "label": "5-100 (metered): 5 credits per 50-id chunk, so a 50-id batch is 5 credits and the 1,000-id maximum is 100. Batching is what makes this cheap: the same 1,000 channels fetched one at a time through GET /v1/youtube/channel cost 1,000 credits. A chunk is charged whether or not every id in it resolves, so there is no per-id refund; a call that resolves nothing at all is refunded in full",
  "metered": true,
  "range": [
   5,
   100
  ]
 },
 "POST youtube/transcripts": {
  "credits": 3,
  "desc": "Up to 100 YouTube video ids → one transcript per row, failed ids refunded.",
  "dryRun": false,
  "label": "3-300 (metered): 3 credits per successful transcript. Up to 100 ids per call: the call holds ids × 3 up front (a full batch holds 300) and refunds every not_found, errored and deferred row",
  "metered": true,
  "range": [
   3,
   300
  ]
 },
 "POST youtube/videos": {
  "credits": 5,
  "desc": "Batch get YouTube video details (up to 1000)",
  "dryRun": false,
  "label": "5-100 (metered): 5 credits per 50-id chunk, so a 50-id batch is 5 credits and the 1,000-id maximum is 100. Batching is what makes this cheap: the same 1,000 videos fetched one at a time through GET /v1/youtube/video cost 1,000 credits. A chunk is charged whether or not every id in it resolves, so there is no per-id refund; a call that resolves nothing at all is refunded in full",
  "metered": true,
  "range": [
   5,
   100
  ]
 },
 "_conditional": {
  "GET google/company/ads": [
   {
    "credits": 25,
    "note": "openapi get_ad_details param: 'Set to true to get the ad details. Will cost 25 credits.' Base is 5. NOT measured — the 08.23.26 sweep billed the 5cr base only. Recorded in findings.md:885 as a conditional-price instance",
    "param": "get_ad_details",
    "value": "true"
   }
  ],
  "GET instagram/comment": [
   {
    "credits": 15,
    "note": "openapi deep_scan param: 'Bills 15 credits instead of 5.' Confirmed by measurement 08.23.26 (endpoint-sweep/conditionals-a: base 5 -> 15)",
    "param": "deep_scan",
    "value": "true"
   }
  ],
  "GET tiktok/comment": [
   {
    "credits": 6,
    "note": "openapi deep_scan param: 'Bills 6 credits instead of 2.' NOT measured — the 08.23.26 sweep only billed the 2cr base; this number is the vendor's",
    "param": "deep_scan",
    "value": "true"
   }
  ]
 },
 "_gated": {
  "GET facebook/adlibrary/ad/transcript": {
   "cheaper": "pull the media URL from that platform's post/media endpoint (usually 1-5 credits) and transcribe it yourself",
   "credits": 10,
   "unit": "ad"
  },
  "GET facebook/post/transcript": {
   "cheaper": "pull the media URL from that platform's post/media endpoint (usually 1-5 credits) and transcribe it yourself",
   "credits": 10,
   "unit": "post"
  },
  "GET instagram/media/transcript": {
   "cheaper": "pull the media URL from that platform's post/media endpoint (usually 1-5 credits) and transcribe it yourself",
   "credits": 10,
   "unit": "media"
  },
  "GET linkedin/post/transcript": {
   "cheaper": "pull the media URL from that platform's post/media endpoint (usually 1-5 credits) and transcribe it yourself",
   "credits": 10,
   "unit": "post"
  },
  "GET reddit/post/transcript": {
   "cheaper": "pull the media URL from that platform's post/media endpoint (usually 1-5 credits) and transcribe it yourself",
   "credits": 10,
   "unit": "post"
  },
  "GET rumble/video/transcript": {
   "cheaper": "pull the media URL from that platform's post/media endpoint (usually 1-5 credits) and transcribe it yourself",
   "credits": 10,
   "unit": "video"
  },
  "GET tiktok/post/transcript": {
   "cheaper": "pull the media URL from that platform's post/media endpoint (usually 1-5 credits) and transcribe it yourself",
   "credits": 10,
   "unit": "post"
  },
  "GET twitter/tweet/transcript": {
   "cheaper": "pull the media URL from that platform's post/media endpoint (usually 1-5 credits) and transcribe it yourself",
   "credits": 10,
   "unit": "tweet"
  },
  "GET youtube/video/transcript": {
   "cheaper": "GET youtube/video/subtitles — 1 credit, the same words straight off the caption track",
   "credits": 3,
   "unit": "video"
  }
 },
 "_platforms": {
  "airbnb": {
   "category": "research",
   "endpoints": 4
  },
  "aliexpress": {
   "category": "research",
   "endpoints": 9
  },
  "amazon": {
   "category": "social_media",
   "endpoints": 9
  },
  "apartments": {
   "category": "research",
   "endpoints": 2
  },
  "app_store": {
   "category": "research",
   "endpoints": 9
  },
  "apple_maps": {
   "category": "research",
   "endpoints": 2
  },
  "apple_music": {
   "category": "social_media",
   "endpoints": 5
  },
  "baidu": {
   "category": "research",
   "endpoints": 1
  },
  "bestbuy": {
   "category": "research",
   "endpoints": 1
  },
  "bing": {
   "category": "research",
   "endpoints": 7
  },
  "bluesky": {
   "category": "social_media",
   "endpoints": 6
  },
  "booking": {
   "category": "research",
   "endpoints": 4
  },
  "content_analysis": {
   "category": "research",
   "endpoints": 10
  },
  "douyin": {
   "category": "social_media",
   "endpoints": 8
  },
  "duckduckgo": {
   "category": "research",
   "endpoints": 7
  },
  "ebay": {
   "category": "research",
   "endpoints": 2
  },
  "economy": {
   "category": "research",
   "endpoints": 9
  },
  "etsy": {
   "category": "research",
   "endpoints": 4
  },
  "facebook": {
   "category": "social_media",
   "endpoints": 35
  },
  "finance": {
   "category": "research",
   "endpoints": 8
  },
  "g2": {
   "category": "research",
   "endpoints": 7
  },
  "gab": {
   "category": "social_media",
   "endpoints": 5
  },
  "github": {
   "category": "research",
   "endpoints": 14
  },
  "goodreads": {
   "category": "research",
   "endpoints": 10
  },
  "google": {
   "category": "social_media",
   "endpoints": 23
  },
  "google_news": {
   "category": "research",
   "endpoints": 1
  },
  "google_play": {
   "category": "research",
   "endpoints": 11
  },
  "google_shopping": {
   "category": "research",
   "endpoints": 5
  },
  "google_trends": {
   "category": "research",
   "endpoints": 4
  },
  "gumtree": {
   "category": "research",
   "endpoints": 11
  },
  "hackernews": {
   "category": "research",
   "endpoints": 5
  },
  "hm": {
   "category": "research",
   "endpoints": 6
  },
  "home_depot": {
   "category": "research",
   "endpoints": 4
  },
  "homes": {
   "category": "research",
   "endpoints": 1
  },
  "idealo": {
   "category": "research",
   "endpoints": 2
  },
  "ikea": {
   "category": "research",
   "endpoints": 1
  },
  "instagram": {
   "category": "social_media",
   "endpoints": 46
  },
  "jobs": {
   "category": "research",
   "endpoints": 18
  },
  "kick": {
   "category": "social_media",
   "endpoints": 1
  },
  "klarna": {
   "category": "research",
   "endpoints": 18
  },
  "kohls": {
   "category": "research",
   "endpoints": 5
  },
  "komi": {
   "category": "social_media",
   "endpoints": 1
  },
  "kroger": {
   "category": "research",
   "endpoints": 1
  },
  "kwai": {
   "category": "social_media",
   "endpoints": 3
  },
  "linkbio": {
   "category": "social_media",
   "endpoints": 1
  },
  "linkedin": {
   "category": "social_media",
   "endpoints": 78
  },
  "linkme": {
   "category": "social_media",
   "endpoints": 1
  },
  "linktree": {
   "category": "social_media",
   "endpoints": 1
  },
  "naver": {
   "category": "social_media",
   "endpoints": 21
  },
  "npm": {
   "category": "research",
   "endpoints": 2
  },
  "on_page": {
   "category": "research",
   "endpoints": 1
  },
  "perplexity": {
   "category": "research",
   "endpoints": 1
  },
  "pillar": {
   "category": "social_media",
   "endpoints": 1
  },
  "pinterest": {
   "category": "social_media",
   "endpoints": 7
  },
  "polymarket": {
   "category": "research",
   "endpoints": 2
  },
  "prism": {
   "category": "research",
   "endpoints": 54
  },
  "producthunt": {
   "category": "research",
   "endpoints": 5
  },
  "pypi": {
   "category": "research",
   "endpoints": 1
  },
  "quora": {
   "category": "social_media",
   "endpoints": 7
  },
  "realtor": {
   "category": "research",
   "endpoints": 2
  },
  "reddit": {
   "category": "social_media",
   "endpoints": 16
  },
  "redfin": {
   "category": "research",
   "endpoints": 2
  },
  "rumble": {
   "category": "social_media",
   "endpoints": 5
  },
  "search": {
   "category": "research",
   "endpoints": 6
  },
  "sephora": {
   "category": "research",
   "endpoints": 11
  },
  "snapchat": {
   "category": "social_media",
   "endpoints": 2
  },
  "soundcloud": {
   "category": "social_media",
   "endpoints": 1
  },
  "spotify": {
   "category": "social_media",
   "endpoints": 7
  },
  "sprouts": {
   "category": "research",
   "endpoints": 2
  },
  "stackoverflow": {
   "category": "research",
   "endpoints": 4
  },
  "steam": {
   "category": "research",
   "endpoints": 2
  },
  "target": {
   "category": "research",
   "endpoints": 5
  },
  "tavily": {
   "category": "research",
   "endpoints": 4
  },
  "telegram": {
   "category": "social_media",
   "endpoints": 5
  },
  "threads": {
   "category": "social_media",
   "endpoints": 6
  },
  "tiktok": {
   "category": "social_media",
   "endpoints": 39
  },
  "tiktokshop": {
   "category": "social_media",
   "endpoints": 11
  },
  "tripadvisor": {
   "category": "research",
   "endpoints": 15
  },
  "trustpilot": {
   "category": "research",
   "endpoints": 3
  },
  "truthsocial": {
   "category": "social_media",
   "endpoints": 3
  },
  "twitch": {
   "category": "social_media",
   "endpoints": 4
  },
  "twitter": {
   "category": "social_media",
   "endpoints": 28
  },
  "us_congress_trades": {
   "category": "research",
   "endpoints": 19
  },
  "utility": {
   "category": "social_media",
   "endpoints": 13
  },
  "walmart": {
   "category": "research",
   "endpoints": 5
  },
  "wayfair": {
   "category": "research",
   "endpoints": 3
  },
  "web": {
   "category": "research",
   "endpoints": 27
  },
  "weibo": {
   "category": "social_media",
   "endpoints": 8
  },
  "wikipedia": {
   "category": "research",
   "endpoints": 2
  },
  "xiaohongshu": {
   "category": "social_media",
   "endpoints": 6
  },
  "yahoo": {
   "category": "research",
   "endpoints": 1
  },
  "yandex": {
   "category": "research",
   "endpoints": 2
  },
  "yelp": {
   "category": "research",
   "endpoints": 5
  },
  "youtube": {
   "category": "social_media",
   "endpoints": 32
  },
  "zillow": {
   "category": "research",
   "endpoints": 3
  }
 },
 "_unpriced": [
  "cohort-queries/",
  "cohorts"
 ]
}
export default COSTS_REAL
