const axios = require('axios');

// ================= SCRAPE FUNCTION =================

async function ScrapeBMKG() {
  try {
    const response = await axios.get('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json', { timeout: 15000 });
    const earthquakeData = response.data.Infogempa.gempa;
    return {
      date: earthquakeData.Tanggal,
      time: earthquakeData.Jam,
      magnitude: earthquakeData.Magnitudo || earthquakeData.magnitude || 'No disponible',
      depth: earthquakeData.Kedalaman,
      location: earthquakeData.Wilayah,
      coordinates: earthquakeData.Coordinates,
      potential: earthquakeData.Potensi,
      feltIn: earthquakeData.Dirasakan || 'No hay información de sensación',
      shakemap: earthquakeData.Shakemap
        ? `https://data.bmkg.go.id/DataMKG/TEWS/${earthquakeData.Shakemap}`
        : null
    };
  } catch (error) {
    console.error('Error fetching earthquake data:', error.message);
    return null;
  }
}

// ================= ROUTE =================

module.exports = function(app) {
  // Route: /bmkg/gempa
  app.get('/tools/bmkg/gempa', async (req, res) => {
    try {
      const result = await ScrapeBMKG();
      if (!result) {
        return res.status(500).json({ status: false, error: 'No se pudieron obtener datos de BMKG' });
      }
      res.json({ status: true, result });
    } catch (err) {
      console.error(err);
      res.status(500).json({ status: false, error: 'Error al obtener datos deBMKG' });
    }
  });
};
