// ==========================================
// ABUYOG, LEYTE INTERACTIVE WEBGIS
// ==========================================

// DATA SOURCES

const HAZARDS_URL =
  "https://raw.githubusercontent.com/christypido12-netizen/Abuyog-Hazard-and-Evacuation-Map/main/hazards.geojson";

const EVACUATION_URL =
  "https://raw.githubusercontent.com/christypido12-netizen/Abuyog-Hazard-and-Evacuation-Map/main/Evacuation%20Center.csv";

// MUNICIPAL REFERENCE POINT
// Abuyog Municipal Hall / MDRRMO

const COMMAND_POINT = [10.7469, 125.0127];

// MAP INITIALIZATION

const map = L.map("map").setView([10.7469, 125.0127], 12);

// BASE MAPS

const osm = L.tileLayer(
  "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
  {
    attribution: "&copy; OpenStreetMap contributors"
  }
);

const topo = L.tileLayer(
  "https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png",
  {
    attribution: "Map data: &copy; OpenStreetMap contributors, SRTM"
  }
);

const satellite = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  {
    attribution: "Tiles &copy; Esri"
  }
);

osm.addTo(map);

L.control.layers(
  {
    "OpenStreetMap": osm,
    "Topographic": topo,
    "Satellite": satellite
  },
  null,
  { collapsed: true }
).addTo(map);

// FEATURE LAYERS

const hazardLayer = L.layerGroup().addTo(map);
const evacuationLayer = L.layerGroup().addTo(map);

// ==========================================
// MUNICIPAL REFERENCE MARKER
// PURPLE STAR SYMBOL
// ==========================================

const commandIcon = L.divIcon({
  className: "custom-command-marker",
  html: "★",
  iconSize: [32, 32],
  iconAnchor: [16, 16]
});

const commandMarker = L.marker(COMMAND_POINT, {
  icon: commandIcon,
  zIndexOffset: 1000
}).addTo(map);

commandMarker.bindPopup(`
  <div class="popup-title">Municipal Reference Point</div>
  <strong>Abuyog Municipal Hall / MDRRMO</strong><br>
  Latitude: 10.7469° N<br>
  Longitude: 125.0127° E
`);

// DATA STORAGE

let allFeatures = [];

let hazardsRawData = null;
let evacuationRawData = null;

// RISK COLORS

const riskColors = {
  high: "#e74c3c",
  moderate: "#f39c12",
  low: "#27ae60",
  safe: "#3498db",
  unknown: "#7f8c8d"
};

// ==========================================
// HELPER FUNCTIONS
// ==========================================

function normalizeText(value) {
  return String(value ?? "").trim();
}

function normalizeCategory(value) {
  const category = normalizeText(value).toLowerCase();

  if (category.includes("flood")) {
    return "flood";
  }

  if (category.includes("landslide")) {
    return "landslide";
  }

  if (
    category.includes("evacuation") ||
    category.includes("center")
  ) {
    return "evacuation center";
  }

  return category;
}

function normalizeRisk(value) {
  const risk = normalizeText(value).toLowerCase();

  if (risk.includes("high")) return "high";
  if (risk.includes("moderate")) return "moderate";
  if (risk.includes("low")) return "low";
  if (risk.includes("safe")) return "safe";

  return "unknown";
}

function getRiskColor(risk) {
  return riskColors[normalizeRisk(risk)] || riskColors.unknown;
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    };

    return entities[character];
  });
}

// ==========================================
// CSV PARSER THAT SUPPORTS QUOTED VALUES
// ==========================================

function parseCSV(text) {
  const rows = [];
  let row = [];
  let value = "";
  let insideQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    const nextCharacter = text[i + 1];

    if (character === '"' && insideQuotes && nextCharacter === '"') {
      value += '"';
      i++;
    } else if (character === '"') {
      insideQuotes = !insideQuotes;
    } else if (character === "," && !insideQuotes) {
      row.push(value.trim());
      value = "";
    } else if (
      (character === "\n" || character === "\r") &&
      !insideQuotes
    ) {
      if (character === "\r" && nextCharacter === "\n") {
        i++;
      }

      row.push(value.trim());

      if (row.some(cell => cell !== "")) {
        rows.push(row);
      }

      row = [];
      value = "";
    } else {
      value += character;
    }
  }

  if (value.length > 0 || row.length > 0) {
    row.push(value.trim());

    if (row.some(cell => cell !== "")) {
      rows.push(row);
    }
  }

  if (rows.length < 2) {
    return [];
  }

  const headers = rows[0].map(header =>
    header.replace(/^\uFEFF/, "").trim().toLowerCase()
  );

  return rows.slice(1).map(columns => {
    const record = {};

    headers.forEach((header, index) => {
      record[header] = columns[index] ?? "";
    });

    return record;
  });
}

function getCSVValue(record, possibleNames) {
  for (const name of possibleNames) {
    const value = record[name.toLowerCase()];

    if (value !== undefined && value !== "") {
      return value;
    }
  }

  return "";
}

// ==========================================
// HAZARD DATA
// ==========================================

function loadHazards(geojson) {
  if (!geojson || !Array.isArray(geojson.features)) {
    throw new Error("Invalid hazard GeoJSON format.");
  }

  let count = 0;

  geojson.features.forEach(feature => {
    if (
      !feature.geometry ||
      feature.geometry.type !== "Point" ||
      !Array.isArray(feature.geometry.coordinates)
    ) {
      return;
    }

    const properties = feature.properties || {};
    const coordinates = feature.geometry.coordinates;

    // GeoJSON coordinates use [longitude, latitude].

    const longitude = Number(coordinates[0]);
    const latitude = Number(coordinates[1]);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return;
    }

    const category = normalizeCategory(
      properties.feature_type || properties.category || "Hazard"
    );

    const risk = normalizeRisk(
      properties.risk_level || properties.risk || "unknown"
    );

    const name =
      properties.name ||
      properties.barangay ||
      "Unnamed Hazard Location";

    const barangay = properties.barangay || name;

    const notes = properties.notes || "";
    const nearest = properties.nearest || "";

    // HAZARD MARKERS: COLOR REPRESENTS RISK LEVEL

    const marker = L.circleMarker(
      [latitude, longitude],
      {
        radius: 8,
        color: "#ffffff",
        weight: 1.5,
        fillColor: getRiskColor(risk),
        fillOpacity: 0.9
      }
    );

    marker.bindPopup(`
      <div class="popup-title">${escapeHTML(name)}</div>
      <b>Category:</b> ${escapeHTML(category)}<br>
      <b>Risk Level:</b> ${escapeHTML(risk)}<br>
      <b>Barangay:</b> ${escapeHTML(barangay)}<br>
      <b>Latitude:</b> ${latitude}<br>
      <b>Longitude:</b> ${longitude}<br>
      ${notes ? `<b>Notes:</b> ${escapeHTML(notes)}<br>` : ""}
      ${nearest ? `<b>Nearest:</b> ${escapeHTML(nearest)}` : ""}
    `);

    hazardLayer.addLayer(marker);

    allFeatures.push({
      name,
      category,
      risk,
      barangay,
      latitude,
      longitude,
      marker,
      layerType: "hazard"
    });

    count++;
  });

  return count;
}

// ==========================================
// EVACUATION CENTER DATA
// ==========================================

function loadEvacuationCenters(csvText) {
  const records = parseCSV(csvText);
  let count = 0;

  records.forEach(record => {
    const name = getCSVValue(record, [
      "name",
      "center_name",
      "evacuation_center",
      "evacuation center"
    ]) || "Unnamed Evacuation Center";

    const category = "evacuation center";

    const risk = normalizeRisk(
      getCSVValue(record, ["risk", "risk_level"]) || "safe"
    );

    const barangay = getCSVValue(record, [
      "barangay",
      "location"
    ]);

    const latitude = Number(
      getCSVValue(record, ["lat", "latitude"])
    );

    const longitude = Number(
      getCSVValue(record, ["lng", "lon", "long", "longitude"])
    );

    const notes = getCSVValue(record, ["notes", "description"]);
    const capacity = getCSVValue(record, ["capacity"]);

    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      console.warn(
        "Skipped evacuation record with invalid coordinates:",
        record
      );
      return;
    }

    // BLUE SQUARE WITH PLUS SYMBOL

    const evacuationIcon = L.divIcon({
      className: "custom-evacuation-marker",
      html: `
        <div style="
          width: 20px;
          height: 20px;
          background: #3498db;
          border: 2px solid white;
          border-radius: 3px;
          color: white;
          font-size: 16px;
          font-weight: bold;
          line-height: 16px;
          text-align: center;
          box-shadow: 0 1px 5px rgba(0,0,0,0.5);
        ">+</div>
      `,
      iconSize: [20, 20],
      iconAnchor: [10, 10]
    });

    const marker = L.marker(
      [latitude, longitude],
      { icon: evacuationIcon }
    );

    marker.bindPopup(`
      <div class="popup-title">${escapeHTML(name)}</div>
      <b>Category:</b> Evacuation Center<br>
      <b>Barangay:</b> ${escapeHTML(barangay || "Not specified")}<br>
      <b>Latitude:</b> ${latitude}<br>
      <b>Longitude:</b> ${longitude}<br>
      ${capacity ? `<b>Capacity:</b> ${escapeHTML(capacity)}<br>` : ""}
      ${notes ? `<b>Notes:</b> ${escapeHTML(notes)}` : ""}
    `);

    evacuationLayer.addLayer(marker);

    allFeatures.push({
      name,
      category,
      risk,
      barangay,
      latitude,
      longitude,
      marker,
      layerType: "evacuation"
    });

    count++;
  });

  return count;
}

// ==========================================
// FILTERS
// ==========================================

function applyFilters() {
  hazardLayer.clearLayers();
  evacuationLayer.clearLayers();

  const selectedCategories = Array.from(
    document.querySelectorAll(".layer-filter:checked")
  ).map(input => normalizeCategory(input.value));

  const selectedRisk = document.getElementById("risk-filter").value;

  const visibleFeatures = allFeatures.filter(feature => {
    const categoryMatch = selectedCategories.includes(feature.category);

    const isEvacuation = feature.category === "evacuation center";

    const riskMatch =
      selectedRisk === "all" ||
      isEvacuation ||
      feature.risk === selectedRisk;

    return categoryMatch && riskMatch;
  });

  visibleFeatures.forEach(feature => {
    if (feature.layerType === "evacuation") {
      evacuationLayer.addLayer(feature.marker);
    } else {
      hazardLayer.addLayer(feature.marker);
    }
  });

  updateFeatureDirectory(visibleFeatures);
}

// ==========================================
// FEATURE DIRECTORY
// ==========================================

function updateFeatureDirectory(features) {
  const featureList = document.getElementById("feature-list");
  const featureCount = document.getElementById("feature-count");

  featureCount.textContent =
    `Showing ${features.length} of ${allFeatures.length} features`;

  featureList.innerHTML = "";

  if (features.length === 0) {
    featureList.innerHTML =
      '<p class="empty-message">No features match the selected filters.</p>';
    return;
  }

  features.forEach(feature => {
    const item = document.createElement("div");
    item.className = "feature-item";

    const name = document.createElement("strong");
    name.textContent = feature.name;

    const details = document.createElement("span");
    details.textContent =
      `${feature.category} | ${feature.risk} | ${feature.barangay || "No barangay listed"}`;

    item.appendChild(name);
    item.appendChild(details);

    item.addEventListener("click", () => {
      map.setView(
        [feature.latitude, feature.longitude],
        16
      );

      feature.marker.openPopup();
    });

    featureList.appendChild(item);
  });
}

// ==========================================
// DOWNLOAD BUTTONS
// ==========================================

function updateDownloadButtons() {
  const csvButton = document.getElementById("downloadCSV");
  const geojsonButton = document.getElementById("downloadGeoJSON");
  const status = document.getElementById("download-status");

  csvButton.disabled = !evacuationRawData;
  geojsonButton.disabled = !hazardsRawData;

  if (hazardsRawData && evacuationRawData) {
    status.textContent = "Both datasets are ready for download.";
  } else if (hazardsRawData) {
    status.textContent = "GeoJSON is ready. CSV is not available yet.";
  } else if (evacuationRawData) {
    status.textContent = "CSV is ready. GeoJSON is not available yet.";
  } else {
    status.textContent = "Download unavailable. Check data loading.";
  }
}

function downloadFile(content, filename, mimeType) {
  if (!content) {
    alert("The requested file is not available.");
    return;
  }

  const blob = new Blob(
    [content],
    { type: mimeType }
  );

  const downloadURL = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = downloadURL;
  link.download = filename;

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => {
    URL.revokeObjectURL(downloadURL);
  }, 1500);
}

// DOWNLOAD CSV

document.getElementById("downloadCSV").addEventListener("click", () => {
  downloadFile(
    evacuationRawData,
    "Abuyog_Evacuation_Centers.csv",
    "text/csv;charset=utf-8;"
  );
});

// DOWNLOAD GEOJSON

document.getElementById("downloadGeoJSON").addEventListener("click", () => {
  downloadFile(
    hazardsRawData,
    "Abuyog_Hazards.geojson",
    "application/geo+json;charset=utf-8;"
  );
});

// ==========================================
// LOAD MAP DATA
// ==========================================

async function loadMapData() {
  const featureList = document.getElementById("feature-list");

  featureList.innerHTML =
    '<p class="empty-message">Loading spatial data...</p>';

  try {
    const results = await Promise.allSettled([
      fetch(HAZARDS_URL),
      fetch(EVACUATION_URL)
    ]);

    let hazardCount = 0;
    let evacuationCount = 0;

    // LOAD HAZARD GEOJSON

    if (results[0].status === "fulfilled") {
      const response = results[0].value;

      if (response.ok) {
        try {
          hazardsRawData = await response.text();

          const parsedGeoJSON = JSON.parse(hazardsRawData);
          hazardCount = loadHazards(parsedGeoJSON);
        } catch (error) {
          hazardsRawData = null;
          console.error("Error processing hazard GeoJSON:", error);
        }
      } else {
        console.error(
          "Hazard GeoJSON request failed:",
          response.status
        );
      }
    } else {
      console.error(
        "Could not fetch hazard GeoJSON:",
        results[0].reason
      );
    }

    // LOAD EVACUATION CSV

    if (results[1].status === "fulfilled") {
      const response = results[1].value;

      if (response.ok) {
        try {
          evacuationRawData = await response.text();

          evacuationCount = loadEvacuationCenters(evacuationRawData);
        } catch (error) {
          evacuationRawData = null;
          console.error("Error processing evacuation CSV:", error);
        }
      } else {
        console.error(
          "Evacuation CSV request failed:",
          response.status
        );
      }
    } else {
      console.error(
        "Could not fetch evacuation CSV:",
        results[1].reason
      );
    }

    // UPDATE MAP AND DOWNLOAD BUTTONS

    applyFilters();
    updateDownloadButtons();

    // ZOOM TO LOADED FEATURES

    const featureCoordinates = allFeatures.map(feature => [
      feature.latitude,
      feature.longitude
    ]);

    featureCoordinates.push(COMMAND_POINT);

    if (featureCoordinates.length > 1) {
      const bounds = L.latLngBounds(featureCoordinates);
      map.fitBounds(bounds, { padding: [30, 30] });
    }

    console.log("WebGIS data loading completed.");
    console.log("Hazard features:", hazardCount);
    console.log("Evacuation centers:", evacuationCount);
    console.log("Total features:", allFeatures.length);

  } catch (error) {
    console.error("WebGIS loading error:", error);

    featureList.innerHTML =
      '<p class="empty-message">Unable to load spatial data. Check your data URLs and internet connection.</p>';

    updateDownloadButtons();
  }
}

// ==========================================
// EVENT LISTENERS
// ==========================================

// FEATURE FILTERS

document.querySelectorAll(".layer-filter").forEach(input => {
  input.addEventListener("change", applyFilters);
});

// RISK FILTER

document.getElementById("risk-filter").addEventListener("change", applyFilters);

// RESET MAP VIEW

document.getElementById("btn-reset-view").addEventListener("click", () => {
  map.setView([10.7250, 125.0020], 12);
});

// ==========================================
// START WEBGIS
// ==========================================

updateDownloadButtons();
loadMapData();
