const express = require('express');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');
const { getRedisClient } = require('../config/redis');

const router = express.Router();

// Generate QR code for authentication
router.post('/generate', async (req, res) => {
  try {
    const sessionId = uuidv4();
    const timestamp = Date.now();
    
    // Store session data in Redis with expiration
    const redisClient = getRedisClient();
    const sessionData = {
      sessionId,
      status: 'pending',
      timestamp,
      browserSocketId: null,
      mobileSocketId: null
    };

    const timeout = parseInt(process.env.QR_CODE_TIMEOUT) || 60000; // 1 minute default
    await redisClient.setEx(`qr_session:${sessionId}`, Math.floor(timeout / 1000), JSON.stringify(sessionData));

    // Create QR code data
    const qrData = {
      sessionId,
      timestamp,
      service: 'auth',
      version: '1.0'
    };

    // Generate QR code
    const qrCodeDataURL = await QRCode.toDataURL(JSON.stringify(qrData), {
      errorCorrectionLevel: 'M',
      type: 'image/png',
      quality: 0.92,
      margin: 1,
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      },
      width: 256
    });

    res.json({
      sessionId,
      qrCode: qrCodeDataURL,
      expiresIn: timeout,
      timestamp
    });

  } catch (error) {
    console.error('Error generating QR code:', error);
    res.status(500).json({ error: 'Failed to generate QR code' });
  }
});

// Check QR code session status
router.get('/status/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const redisClient = getRedisClient();
    
    const sessionData = await redisClient.get(`qr_session:${sessionId}`);
    
    if (!sessionData) {
      return res.status(404).json({ error: 'Session not found or expired' });
    }

    const session = JSON.parse(sessionData);
    
    res.json({
      sessionId,
      status: session.status,
      timestamp: session.timestamp
    });

  } catch (error) {
    console.error('Error checking QR code status:', error);
    res.status(500).json({ error: 'Failed to check session status' });
  }
});

// Validate QR code (used by mobile app)
router.post('/validate', async (req, res) => {
  try {
    const { qrData } = req.body;
    
    if (!qrData) {
      return res.status(400).json({ error: 'QR data is required' });
    }

    let parsedData;
    try {
      parsedData = JSON.parse(qrData);
    } catch (e) {
      return res.status(400).json({ error: 'Invalid QR code data' });
    }

    const { sessionId } = parsedData;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'Invalid QR code: missing session ID' });
    }

    const redisClient = getRedisClient();
    const sessionData = await redisClient.get(`qr_session:${sessionId}`);
    
    if (!sessionData) {
      return res.status(404).json({ error: 'Session not found or expired' });
    }

    const session = JSON.parse(sessionData);
    
    if (session.status !== 'pending') {
      return res.status(400).json({ error: 'Session is not in pending state' });
    }

    res.json({
      valid: true,
      sessionId,
      timestamp: session.timestamp
    });

  } catch (error) {
    console.error('Error validating QR code:', error);
    res.status(500).json({ error: 'Failed to validate QR code' });
  }
});

module.exports = router;