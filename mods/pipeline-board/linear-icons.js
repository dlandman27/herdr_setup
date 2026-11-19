// Linear's project icons as emoji: Linear's own icon set (by name) and Slack-style :shortcodes:. Linear
// doesn't publish its icon artwork, so each named icon gets the nearest emoji; unknown ones fall back
// to the project glyph.
const NAMED = {
  Alert: "⚠️", AmericanFootBall: "🏈", Bank: "🏦", BarChart: "📊", Basketball: "🏀", Bolt: "⚡", Bones: "🦴",
  Brush: "🖌️", Bug: "🐛", Calculator: "🧮", Cart: "🛒", Connected: "🔗", Crane: "🏗️", CreditCard: "💳",
  CrossedOutCalendar: "📅", Crown: "👑", CrystalBall: "🔮", Dashboard: "📈", Database: "🗄️", Dice: "🎲",
  Dollar: "💲", DollarBill: "💵", Favorite: "⭐", Fire: "🔥", Flower: "🌸", Function: "ƒ", Gears: "⚙️",
  Golf: "⛳", Health: "❤️‍🩹", Joystick: "🕹️", Link: "🔗", Lock: "🔒", MagicWand: "🪄", MobilePhone: "📱",
  MusicKey: "🎵", NotePad: "🗒️", PalmTree: "🌴", PieChart: "🥧", PokerCard: "🃏", Present: "🎁", Radar: "📡",
  Refresh: "🔄", Robot: "🤖", Rocket: "🚀", Runner: "🏃", SafetyKit: "🧰", Shield: "🛡️", Shop: "🏪",
  Spreadsheet: "📋", Stadium: "🏟️", Subgroup: "🧩", Surfer: "🏄", TennisBall: "🎾", ThumbsUp: "👍",
  Union: "🔀", Updated: "🔁", Users: "👥", Video: "🎬",
};
const CODES = {
  arrows_counterclockwise: "🔄", chart_with_downwards_trend: "📉", eagle: "🦅", joystick: "🕹️", lock: "🔒",
  mag: "🔍", owl: "🦉", package: "📦", rabbit: "🐇", test_tube: "🧪", wastebasket: "🗑️", wheel_of_dharma: "☸️",
  zap: "⚡", rocket: "🚀", fire: "🔥", bug: "🐛", star: "⭐", tada: "🎉", wrench: "🔧", hammer: "🔨",
};

// The emoji for a Linear project icon, or null (no icon, or one we don't know).
export function linearEmoji(icon) {
  if (!icon) return null;
  const code = /^:(.+):$/.exec(icon);
  if (code) return CODES[code[1]] ?? null;
  if (/\p{Extended_Pictographic}/u.test(icon)) return icon;
  return NAMED[icon] ?? null;
}
