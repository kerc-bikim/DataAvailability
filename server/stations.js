/** Station filters: comma lists and * wildcards, as Influx regular expressions. */

function stationInfluxRegex(sta) {
  if (sta == null) return null;
  const text = String(sta).trim();
  if (text === '' || text === '*') return null;
  if (text.length > 4000) throw new Error('station filter is too long');
  const tokens = text.split(',').map((part) => part.trim()).filter(Boolean);
  if (!tokens.length || tokens.some((token) => token === '*')) return null;
  const alternatives = tokens.map(globToRegex);
  return `/^(${alternatives.join('|')})$/`;
}

function stationPattern(sta) {
  const regex = stationInfluxRegex(sta);
  if (regex == null) return null;
  return new RegExp(regex.slice(1, -1));
}

function globToRegex(token) {
  if ([...token].some((char) => char.charCodeAt(0) < 32 || char === '/')) {
    throw new Error('invalid station filter');
  }
  return [...token].map((char) => (char === '*' ? '.*' : char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
}

module.exports = { stationInfluxRegex, stationPattern };
