const dotenv = require('dotenv');
dotenv.config();

const app = require('./app');
const connectDB = require('./config/db');

const PORT = process.env.PORT || 5001;

// Connect to MongoDB
connectDB();

app.listen(PORT, () => {
  console.log(`===============================================`);
  console.log(`🥋 Theory Dojo API running on port ${PORT}`);
  console.log(`🌐 Base URL: http://localhost:${PORT}/api/health`);
  console.log(`===============================================`);
});
