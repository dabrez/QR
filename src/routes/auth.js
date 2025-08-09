const express = require('express');
const jwt = require('jsonwebtoken');
const axios = require('axios');
const { getRedisClient } = require('../config/redis');

const router = express.Router();

// OAuth authorization URL generation
router.get('/oauth/url', (req, res) => {
  try {
    const { sessionId, provider = 'default' } = req.query;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'Session ID is required' });
    }

    const state = `${sessionId}:${provider}:${Date.now()}`;
    const authUrl = `${process.env.OAUTH_PROVIDER_URL}/oauth/authorize` +
      `?client_id=${process.env.OAUTH_CLIENT_ID}` +
      `&redirect_uri=${encodeURIComponent(process.env.OAUTH_REDIRECT_URI)}` +
      `&response_type=code` +
      `&scope=read:user` +
      `&state=${encodeURIComponent(state)}`;

    res.json({
      authUrl,
      state,
      sessionId
    });

  } catch (error) {
    console.error('Error generating OAuth URL:', error);
    res.status(500).json({ error: 'Failed to generate OAuth URL' });
  }
});

// OAuth callback handler
router.get('/callback', async (req, res) => {
  try {
    const { code, state, error } = req.query;
    
    if (error) {
      return res.status(400).json({ error: `OAuth error: ${error}` });
    }

    if (!code || !state) {
      return res.status(400).json({ error: 'Missing authorization code or state' });
    }

    // Parse state to get session ID
    const [sessionId, provider, timestamp] = state.split(':');
    
    if (!sessionId) {
      return res.status(400).json({ error: 'Invalid state parameter' });
    }

    // Exchange code for access token
    const tokenResponse = await axios.post(`${process.env.OAUTH_PROVIDER_URL}/oauth/token`, {
      client_id: process.env.OAUTH_CLIENT_ID,
      client_secret: process.env.OAUTH_CLIENT_SECRET,
      code,
      grant_type: 'authorization_code',
      redirect_uri: process.env.OAUTH_REDIRECT_URI
    }, {
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      }
    });

    const { access_token, refresh_token, expires_in } = tokenResponse.data;

    // Get user information
    const userResponse = await axios.get(`${process.env.OAUTH_PROVIDER_URL}/api/user`, {
      headers: {
        'Authorization': `Bearer ${access_token}`,
        'Accept': 'application/json'
      }
    });

    const userData = userResponse.data;

    // Create JWT token for our service
    const jwtPayload = {
      userId: userData.id,
      username: userData.username || userData.login,
      email: userData.email,
      provider,
      sessionId,
      iat: Math.floor(Date.now() / 1000)
    };

    const jwtToken = jwt.sign(jwtPayload, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '15m'
    });

    // Store authentication data in Redis
    const redisClient = getRedisClient();
    const authData = {
      userId: userData.id,
      username: userData.username || userData.login,
      email: userData.email,
      accessToken: access_token,
      refreshToken: refresh_token,
      expiresIn: expires_in,
      provider,
      authenticatedAt: Date.now(),
      jwtToken
    };

    await redisClient.setEx(
      `auth_session:${sessionId}`,
      parseInt(process.env.JWT_EXPIRES_IN?.replace('m', '')) * 60 || 900, // Convert minutes to seconds
      JSON.stringify(authData)
    );

    // Update QR session status
    const qrSessionData = await redisClient.get(`qr_session:${sessionId}`);
    if (qrSessionData) {
      const session = JSON.parse(qrSessionData);
      session.status = 'oauth_completed';
      session.userId = userData.id;
      session.oauthCompletedAt = Date.now();
      
      await redisClient.setEx(
        `qr_session:${sessionId}`,
        300, // 5 minutes
        JSON.stringify(session)
      );

      // Notify connected clients via WebSocket
      req.io.to(`qr_session:${sessionId}`).emit('oauth-completed', {
        sessionId,
        userId: userData.id,
        username: userData.username || userData.login,
        timestamp: session.oauthCompletedAt
      });
    }

    res.json({
      success: true,
      sessionId,
      user: {
        id: userData.id,
        username: userData.username || userData.login,
        email: userData.email
      },
      token: jwtToken
    });

  } catch (error) {
    console.error('OAuth callback error:', error);
    res.status(500).json({ error: 'OAuth authentication failed' });
  }
});

// Exchange QR session for JWT token (used by browser)
router.post('/exchange', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'Session ID is required' });
    }

    const redisClient = getRedisClient();
    
    // Check if OAuth authentication is completed
    const authData = await redisClient.get(`auth_session:${sessionId}`);
    
    if (!authData) {
      return res.status(404).json({ error: 'Authentication not completed or expired' });
    }

    const auth = JSON.parse(authData);
    
    // Verify QR session
    const qrSessionData = await redisClient.get(`qr_session:${sessionId}`);
    if (!qrSessionData) {
      return res.status(404).json({ error: 'QR session not found or expired' });
    }

    const qrSession = JSON.parse(qrSessionData);
    if (qrSession.status !== 'oauth_completed') {
      return res.status(400).json({ 
        error: 'Authentication not completed',
        status: qrSession.status 
      });
    }

    res.json({
      success: true,
      token: auth.jwtToken,
      user: {
        id: auth.userId,
        username: auth.username,
        email: auth.email
      },
      expiresIn: process.env.JWT_EXPIRES_IN || '15m'
    });

  } catch (error) {
    console.error('Token exchange error:', error);
    res.status(500).json({ error: 'Failed to exchange token' });
  }
});

// Verify JWT token
router.post('/verify', (req, res) => {
  try {
    const { token } = req.body;
    
    if (!token) {
      return res.status(400).json({ error: 'Token is required' });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    
    res.json({
      valid: true,
      user: {
        userId: decoded.userId,
        username: decoded.username,
        email: decoded.email,
        provider: decoded.provider
      },
      iat: decoded.iat,
      exp: decoded.exp
    });

  } catch (error) {
    if (error.name === 'JsonWebTokenError') {
      return res.status(401).json({ error: 'Invalid token' });
    }
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token expired' });
    }
    
    console.error('Token verification error:', error);
    res.status(500).json({ error: 'Failed to verify token' });
  }
});

// Refresh access token
router.post('/refresh', async (req, res) => {
  try {
    const { sessionId } = req.body;
    
    if (!sessionId) {
      return res.status(400).json({ error: 'Session ID is required' });
    }

    const redisClient = getRedisClient();
    const authData = await redisClient.get(`auth_session:${sessionId}`);
    
    if (!authData) {
      return res.status(404).json({ error: 'Session not found or expired' });
    }

    const auth = JSON.parse(authData);
    
    if (!auth.refreshToken) {
      return res.status(400).json({ error: 'Refresh token not available' });
    }

    // Use refresh token to get new access token
    const tokenResponse = await axios.post(`${process.env.OAUTH_PROVIDER_URL}/oauth/token`, {
      client_id: process.env.OAUTH_CLIENT_ID,
      client_secret: process.env.OAUTH_CLIENT_SECRET,
      refresh_token: auth.refreshToken,
      grant_type: 'refresh_token'
    }, {
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json'
      }
    });

    const { access_token, refresh_token, expires_in } = tokenResponse.data;

    // Update stored auth data
    auth.accessToken = access_token;
    if (refresh_token) auth.refreshToken = refresh_token;
    auth.expiresIn = expires_in;
    auth.refreshedAt = Date.now();

    // Generate new JWT
    const jwtPayload = {
      userId: auth.userId,
      username: auth.username,
      email: auth.email,
      provider: auth.provider,
      sessionId,
      iat: Math.floor(Date.now() / 1000)
    };

    const jwtToken = jwt.sign(jwtPayload, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '15m'
    });

    auth.jwtToken = jwtToken;

    await redisClient.setEx(
      `auth_session:${sessionId}`,
      parseInt(process.env.JWT_EXPIRES_IN?.replace('m', '')) * 60 || 900,
      JSON.stringify(auth)
    );

    res.json({
      success: true,
      token: jwtToken,
      expiresIn: process.env.JWT_EXPIRES_IN || '15m'
    });

  } catch (error) {
    console.error('Token refresh error:', error);
    res.status(500).json({ error: 'Failed to refresh token' });
  }
});

module.exports = router;