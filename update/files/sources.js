'use strict';

const SOURCES = [
  // Веб
  { id: 'google',   name: 'Google',          cat: 'Веб',      url: 'https://www.google.com/search?q=%s' },
  { id: 'yandex',   name: 'Яндекс',          cat: 'Веб',      url: 'https://yandex.ru/search/?text=%s' },
  { id: 'bing',     name: 'Bing',            cat: 'Веб',      url: 'https://www.bing.com/search?q=%s' },
  { id: 'ddg',      name: 'DuckDuckGo',      cat: 'Веб',      url: 'https://duckduckgo.com/?q=%s' },
  { id: 'brave',    name: 'Brave Search',    cat: 'Веб',      url: 'https://search.brave.com/search?q=%s' },
  { id: 'mailru',   name: 'Поиск Mail.ru',   cat: 'Веб',      url: 'https://go.mail.ru/search?q=%s' },
  // Знания
  { id: 'wiki_ru',  name: 'Википедия (RU)',  cat: 'Знания',   url: 'https://ru.wikipedia.org/w/index.php?search=%s' },
  { id: 'wiki_en',  name: 'Wikipedia (EN)',  cat: 'Знания',   url: 'https://en.wikipedia.org/w/index.php?search=%s' },
  { id: 'scholar',  name: 'Google Scholar',  cat: 'Знания',   url: 'https://scholar.google.com/scholar?q=%s' },
  { id: 'cyberl',   name: 'КиберЛенинка',    cat: 'Знания',   url: 'https://cyberleninka.ru/search?q=%s' },
  { id: 'arxiv',    name: 'arXiv',           cat: 'Знания',   url: 'https://arxiv.org/search/?query=%s&searchtype=all' },
  { id: 'pubmed',   name: 'PubMed',          cat: 'Знания',   url: 'https://pubmed.ncbi.nlm.nih.gov/?term=%s' },
  { id: 'archive',  name: 'Internet Archive',cat: 'Знания',   url: 'https://archive.org/search?query=%s' },
  { id: 'gbooks',   name: 'Google Книги',    cat: 'Знания',   url: 'https://www.google.com/search?tbm=bks&q=%s' },
  { id: 'translate',name: 'Переводчик',      cat: 'Знания',   url: 'https://translate.google.com/?sl=auto&tl=ru&text=%s&op=translate' },
  // Видео
  { id: 'youtube',  name: 'YouTube',         cat: 'Видео',    url: 'https://www.youtube.com/results?search_query=%s' },
  { id: 'rutube',   name: 'RUTUBE',          cat: 'Видео',    url: 'https://rutube.ru/search/?query=%s' },
  { id: 'vkvideo',  name: 'VK Видео',        cat: 'Видео',    url: 'https://vkvideo.ru/?q=%s' },
  // Картинки
  { id: 'gimg',     name: 'Google Картинки', cat: 'Картинки', url: 'https://www.google.com/search?tbm=isch&q=%s' },
  { id: 'yimg',     name: 'Яндекс Картинки', cat: 'Картинки', url: 'https://yandex.ru/images/search?text=%s' },
  { id: 'pinterest',name: 'Pinterest',       cat: 'Картинки', url: 'https://www.pinterest.com/search/pins/?q=%s' },
  // Новости
  { id: 'gnews',    name: 'Google Новости',  cat: 'Новости',  url: 'https://news.google.com/search?q=%s&hl=ru&gl=RU&ceid=RU:ru' },
  { id: 'ynews',    name: 'Яндекс Новости',  cat: 'Новости',  url: 'https://newssearch.yandex.ru/yandsearch?text=%s' },
  { id: 'lenta',    name: 'Lenta.ru',        cat: 'Новости',  url: 'https://lenta.ru/search?query=%s' },
  // Соцсети
  { id: 'reddit',   name: 'Reddit',          cat: 'Соцсети',  url: 'https://www.reddit.com/search/?q=%s' },
  { id: 'x',        name: 'X (Twitter)',     cat: 'Соцсети',  url: 'https://x.com/search?q=%s' },
  { id: 'vk',       name: 'VK',              cat: 'Соцсети',  url: 'https://vk.com/search?c%5Bq%5D=%s' },
  { id: 'tgstat',   name: 'Telegram-каналы', cat: 'Соцсети',  url: 'https://tgstat.ru/search?q=%s' },
  { id: 'dzen',     name: 'Дзен',            cat: 'Соцсети',  url: 'https://dzen.ru/search?query=%s' },
  // Код
  { id: 'github',   name: 'GitHub',          cat: 'Код',      url: 'https://github.com/search?q=%s' },
  { id: 'so',       name: 'Stack Overflow',  cat: 'Код',      url: 'https://stackoverflow.com/search?q=%s' },
  { id: 'habr',     name: 'Хабр',            cat: 'Код',      url: 'https://habr.com/ru/search/?q=%s' },
  { id: 'mdn',      name: 'MDN',             cat: 'Код',      url: 'https://developer.mozilla.org/ru/search?q=%s' },
  { id: 'npm',      name: 'npm',             cat: 'Код',      url: 'https://www.npmjs.com/search?q=%s' },
  { id: 'pypi',     name: 'PyPI',            cat: 'Код',      url: 'https://pypi.org/search/?q=%s' },
  // Покупки
  { id: 'ymarket',  name: 'Яндекс Маркет',   cat: 'Покупки',  url: 'https://market.yandex.ru/search?text=%s' },
  { id: 'ozon',     name: 'Ozon',            cat: 'Покупки',  url: 'https://www.ozon.ru/search/?text=%s' },
  { id: 'wb',       name: 'Wildberries',     cat: 'Покупки',  url: 'https://www.wildberries.ru/catalog/0/search.aspx?search=%s' },
  { id: 'ali',      name: 'AliExpress',      cat: 'Покупки',  url: 'https://aliexpress.ru/wholesale?SearchText=%s' },
  { id: 'avito',    name: 'Авито',           cat: 'Покупки',  url: 'https://www.avito.ru/rossiya?q=%s' },
  { id: 'amazon',   name: 'Amazon',          cat: 'Покупки',  url: 'https://www.amazon.com/s?k=%s' },
  { id: 'ebay',     name: 'eBay',            cat: 'Покупки',  url: 'https://www.ebay.com/sch/i.html?_nkw=%s' },
  // Карты
  { id: 'gmaps',    name: 'Google Карты',    cat: 'Карты',    url: 'https://www.google.com/maps/search/%s' },
  { id: 'ymaps',    name: 'Яндекс Карты',    cat: 'Карты',    url: 'https://yandex.ru/maps/?text=%s' },
  { id: '2gis',     name: '2ГИС',            cat: 'Карты',    url: 'https://2gis.ru/search/%s' },
  { id: 'osm',      name: 'OpenStreetMap',   cat: 'Карты',    url: 'https://www.openstreetmap.org/search?query=%s' }
];
