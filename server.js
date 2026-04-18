require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const bodyParser = require('body-parser');
const path = require('path');

const Report = require('./models/Report');
const User = require('./models/User');
const twilio = require('twilio');

const app = express();
const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
const PORT = process.env.PORT || 3000;

// In-memory fallback if MongoDB is down
let memoryUsers = [];
let memoryReports = [];

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

// --- MongoDB Connection ---
const MONGODB_URI = process.env.MONGO_URI;

mongoose.connect(MONGODB_URI)
  .then(() => console.log('✅ Connected to MongoDB Atlas'))
  .catch((err) => console.error('❌ MongoDB connection error:', err));

// --- API Routes ---

// POST /api/reports
app.post('/api/reports', async (req, res) => {
  try {
    const { title, description, severity, latitude, longitude } = req.body;

    if (!title || !description || !severity || !latitude || !longitude) {
      return res.status(400).json({ error: 'All fields are required.' });
    }

    if (mongoose.connection.readyState !== 1) {
      const dummyReport = {
        _id: Date.now().toString(),
        title,
        description,
        severity,
        location: { type: 'Point', coordinates: [longitude, latitude] }
      };
      memoryReports.push(dummyReport);
      return res.status(201).json({ message: 'Report saved in memory', report: dummyReport });
    }

    const newReport = new Report({
      title,
      description,
      severity,
      location: { type: 'Point', coordinates: [longitude, latitude] }
    });

    await newReport.save();
    res.status(201).json({ message: 'Report submitted successfully!', report: newReport });
  } catch (error) {
    console.error('Error submitting report:', error);
    res.status(500).json({ error: 'Server error while submitting report.' });
  }
});

// GET /api/reports
app.get('/api/reports', async (req, res) => {
  try {
    if (mongoose.connection.readyState !== 1) {
      return res.status(200).json(memoryReports);
    }
    const reports = await Report.find().sort({ createdAt: -1 }).limit(50);
    res.status(200).json(reports);
  } catch (error) {
    console.error('Error fetching reports:', error);
    res.status(500).json({ error: 'Server error while fetching reports.' });
  }
});

// POST /api/users
app.post('/api/users', async (req, res) => {
  try {
    const { name, phone, emergencyContacts } = req.body;

    if (!name || !phone || !emergencyContacts || !Array.isArray(emergencyContacts) || emergencyContacts.length === 0) {
      return res.status(400).json({ error: 'Name, phone, and at least one emergency contact are required.' });
    }

    if (mongoose.connection.readyState !== 1) {
      const dummyUser = {
        _id: Date.now().toString(),
        name,
        phone,
        emergencyContacts
      };
      memoryUsers.push(dummyUser);
      return res.status(201).json({ message: 'Saved in memory!', user: dummyUser });
    }

    const newUser = new User({
      name,
      phone,
      emergencyContacts
    });

    await newUser.save();
    res.status(201).json({ message: 'User registered successfully!', user: newUser });
  } catch (error) {
    console.error('Error registering user:', error);
    res.status(500).json({ error: 'Server error while registering user.' });
  }
});

// POST /api/sos
app.post('/api/sos', async (req, res) => {
  try {
    const { userId, latitude, longitude } = req.body;

    if (!userId) {
      return res.status(400).json({ error: 'User ID is required to send SOS.' });
    }

    let user;
    if (mongoose.connection.readyState !== 1) {
      user = memoryUsers.find(u => u._id === userId);
    } else {
      user = await User.findById(userId);
    }

    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const message = `SOS Alert! ${user.name} needs help at coordinates: ${latitude}, ${longitude}. Live Map: https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;

    // Loop over all contacts and send SMS via Twilio
    for (const contact of user.emergencyContacts) {
      try {
        await twilioClient.messages.create({
          body: message,
          from: process.env.TWILIO_PHONE_NUMBER,
          to: contact.phone
        });
        console.log(`[SMS SENT] Successfully sent to ${contact.name} (${contact.phone})`);
      } catch (err) {
        console.error(`[SMS FAILED] Could not send to ${contact.name} (${contact.phone}):`, err.message);
      }
    }

    res.status(200).json({
      message: 'SOS sent successfully to registered contacts!',
      contacts: user.emergencyContacts
    });
  } catch (error) {
    console.error('Error triggering SOS:', error);
    res.status(500).json({ error: 'Server error while sending SOS.' });
  }
});

// Start Server
app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});