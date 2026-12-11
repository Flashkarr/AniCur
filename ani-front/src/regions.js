// Області України: [українська назва, англійська]. Англійські потрібні для перекладу інтерфейсу.
export const REGIONS = [
  ["Вінницька область", "Vinnytsia Oblast"], ["Волинська область", "Volyn Oblast"],
  ["Дніпропетровська область", "Dnipropetrovsk Oblast"], ["Донецька область", "Donetsk Oblast"],
  ["Житомирська область", "Zhytomyr Oblast"], ["Закарпатська область", "Zakarpattia Oblast"],
  ["Запорізька область", "Zaporizhzhia Oblast"], ["Івано-Франківська область", "Ivano-Frankivsk Oblast"],
  ["Київська область", "Kyiv Oblast"], ["Кіровоградська область", "Kirovohrad Oblast"],
  ["Крим", "Crimea"], ["Луганська область", "Luhansk Oblast"],
  ["Львівська область", "Lviv Oblast"],
  ["Миколаївська область", "Mykolaiv Oblast"], ["Одеська область", "Odesa Oblast"],
  ["Полтавська область", "Poltava Oblast"], ["Рівненська область", "Rivne Oblast"],
  ["Сумська область", "Sumy Oblast"], ["Тернопільська область", "Ternopil Oblast"],
  ["Харківська область", "Kharkiv Oblast"], ["Херсонська область", "Kherson Oblast"],
  ["Хмельницька область", "Khmelnytskyi Oblast"], ["Черкаська область", "Cherkasy Oblast"],
  ["Чернівецька область", "Chernivtsi Oblast"], ["Чернігівська область", "Chernihiv Oblast"],
];

// Значення, які користувачі могли зберегти в профілі раніше. У списку вибору їх уже немає,
// але вони й далі відображаються та перекладаються.
const LEGACY = [
  ["Автономна Республіка Крим", "Autonomous Republic of Crimea"],
  ["м. Київ", "Kyiv (city)"], ["м. Севастополь", "Sevastopol (city)"],
];

export const REGION_DICT = Object.fromEntries([...REGIONS, ...LEGACY]);
export const regionName = (uk, lang) => (lang === "en" ? REGION_DICT[uk] ?? uk : uk);
