const PHONE_EXCLUDE_PATTERN =
  /\b(iPad|Tablet|Tab\b|Watch|Band\b|Buds|AirPods|Earbuds|Chromebook|Laptop|Notebook|TV\b|Monitor|Router|Modem|Hotspot)\b/i;

function cleanValue(value) {
  if (!value) return '';
  const text = value.replace(/\s+/g, ' ').trim();
  const lines = value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines[0] || text;
}

function firstMeasurement(value, unitPattern) {
  const cleaned = cleanValue(value);
  const match = cleaned.match(unitPattern);
  return match ? match[0].trim() : cleaned;
}

function parseNumberUnit(value, defaultUnit = '') {
  if (!value) return { value: null, unit: defaultUnit };
  const cleaned = cleanValue(value);
  const match = cleaned.match(/([\d.]+)\s*([a-zA-Z]+)/);
  if (!match) return { value: null, unit: defaultUnit };
  return {
    value: parseFloat(match[1]),
    unit: match[2],
  };
}

function getSectionValue(sections, sectionName, keyName) {
  const section = sections[sectionName];
  if (!section) return '';
  return section[keyName] || '';
}

function extractYear(name) {
  if (!name) return null;
  const paren = name.match(/\((20\d{2})\)/);
  if (paren) return Number(paren[1]);
  const word = name.match(/\b(20\d{2})\b/);
  if (word) return Number(word[1]);
  return null;
}

function joinParts(parts, separator = ' | ') {
  return parts.filter(Boolean).join(separator);
}

function isPhoneDevice(name, title) {
  const text = `${name} ${title}`;
  if (PHONE_EXCLUDE_PATTERN.test(text)) return false;
  return true;
}

function joinLines(value, separator = ', ') {
  if (!value) return '';
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join(separator);
}

function mapToSchema(sections, meta = {}) {
  const brand = meta.brand || getSectionValue(sections, 'Brand and model', 'Brand') || '';
  const model = meta.name || getSectionValue(sections, 'Brand and model', 'Model') || '';

  const dimensions = {
    width: parseNumberUnit(getSectionValue(sections, 'Design', 'Width'), 'mm'),
    height: parseNumberUnit(getSectionValue(sections, 'Design', 'Height'), 'mm'),
    thickness: parseNumberUnit(getSectionValue(sections, 'Design', 'Thickness'), 'mm'),
  };

  const weight = parseNumberUnit(getSectionValue(sections, 'Design', 'Weight'), 'g');

  const display = joinParts([
    cleanValue(getSectionValue(sections, 'Display', 'Type/technology')),
    firstMeasurement(getSectionValue(sections, 'Display', 'Diagonal size'), /[\d.]+\s*in\b/),
    cleanValue(getSectionValue(sections, 'Display', 'Resolution')),
    cleanValue(getSectionValue(sections, 'Display', 'Pixel density')),
  ]);

  const battery = joinParts([
    cleanValue(getSectionValue(sections, 'Battery', 'Capacity')),
    cleanValue(getSectionValue(sections, 'Battery', 'Type')),
  ]);

  const simCard = joinParts([
    cleanValue(getSectionValue(sections, 'SIM card', 'SIM card type')),
    cleanValue(getSectionValue(sections, 'SIM card', 'SIM card size')),
    cleanValue(getSectionValue(sections, 'SIM card', 'Number of SIM cards')),
  ]);

  const usb = joinParts([
    cleanValue(getSectionValue(sections, 'USB', 'Connector type')),
    cleanValue(getSectionValue(sections, 'USB', 'Version')),
  ]);

  const bluetooth = joinParts([
    cleanValue(getSectionValue(sections, 'Bluetooth', 'Version')),
    joinLines(getSectionValue(sections, 'Bluetooth', 'Features')),
  ]);

  const positioning = joinLines(
    getSectionValue(sections, 'Tracking/Positioning', 'Tracking/Positioning')
  );

  const cameraSections = [
    'Main rear camera',
    'Front camera',
    'Ultra-wide camera',
    'Telephoto camera',
    'Macro camera',
  ];
  const cameraParts = [];
  for (const sectionName of cameraSections) {
    const section = sections[sectionName];
    if (!section) continue;
    const summary = joinParts(
      [
        section['Image resolution'] && `photo ${cleanValue(section['Image resolution'])}`,
        section['Video resolution'] && `video ${cleanValue(section['Video resolution'])}`,
        section.Aperture && `aperture ${cleanValue(section.Aperture)}`,
      ],
      ', '
    );
    if (summary) cameraParts.push(`${sectionName}: ${summary}`);
  }

  const cpu = joinParts([
    cleanValue(getSectionValue(sections, 'System on Chip (SoC)', 'CPU')),
    getSectionValue(sections, 'System on Chip (SoC)', 'CPU cores') &&
      `${getSectionValue(sections, 'System on Chip (SoC)', 'CPU cores')} cores`,
    getSectionValue(sections, 'System on Chip (SoC)', 'CPU frequency') &&
      cleanValue(getSectionValue(sections, 'System on Chip (SoC)', 'CPU frequency')),
  ]);

  const gpu = joinParts([
    cleanValue(getSectionValue(sections, 'System on Chip (SoC)', 'GPU')),
    getSectionValue(sections, 'System on Chip (SoC)', 'GPU cores') &&
      `${getSectionValue(sections, 'System on Chip (SoC)', 'GPU cores')} cores`,
  ]);

  return {
    name: model,
    brand,
    url: meta.url || '',
    model_id: meta.modelId || '',
    release_year: meta.releaseYear ?? extractYear(model),
    Dimensions: dimensions,
    Weight: weight,
    SoC: cleanValue(getSectionValue(sections, 'System on Chip (SoC)', 'SoC')),
    CPU: cpu,
    GPU: gpu,
    RAM: cleanValue(getSectionValue(sections, 'System on Chip (SoC)', 'RAM capacity')),
    Storage: joinLines(getSectionValue(sections, 'Storage', 'Storage')),
    Display: display,
    Battery: battery,
    OS: cleanValue(getSectionValue(sections, 'Operating system', 'Operating system (OS)')),
    Camera: joinParts(cameraParts, '; '),
    SIM_card: simCard,
    'Wi-Fi': joinLines(getSectionValue(sections, 'Wi-Fi', 'Wi-Fi')),
    USB: usb,
    Bluetooth: bluetooth,
    Positioning: positioning,
  };
}

function isWithinYearRange(releaseYear, minYear, maxYear) {
  if (releaseYear == null) return true;
  return releaseYear >= minYear && releaseYear <= maxYear;
}

module.exports = {
  cleanValue,
  parseNumberUnit,
  extractYear,
  isPhoneDevice,
  mapToSchema,
  isWithinYearRange,
};
