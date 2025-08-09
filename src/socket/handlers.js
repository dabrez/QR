const { getRedisClient } = require('../config/redis');

const setupSocketHandlers = (io) => {
  io.on('connection', (socket) => {
    console.log(`Client connected: ${socket.id}`);

    // Browser joins QR session room
    socket.on('join-qr-session', async (data) => {
      try {
        const { sessionId } = data;
        
        if (!sessionId) {
          socket.emit('error', { message: 'Session ID is required' });
          return;
        }

        const redisClient = getRedisClient();
        const sessionData = await redisClient.get(`qr_session:${sessionId}`);
        
        if (!sessionData) {
          socket.emit('error', { message: 'Session not found or expired' });
          return;
        }

        const session = JSON.parse(sessionData);
        session.browserSocketId = socket.id;
        
        await redisClient.setEx(
          `qr_session:${sessionId}`, 
          await redisClient.ttl(`qr_session:${sessionId}`),
          JSON.stringify(session)
        );

        socket.join(`qr_session:${sessionId}`);
        socket.emit('joined-session', { sessionId, status: session.status });
        
        console.log(`Browser joined QR session: ${sessionId}`);
        
      } catch (error) {
        console.error('Error joining QR session:', error);
        socket.emit('error', { message: 'Failed to join session' });
      }
    });

    // Mobile app scans QR code and joins session
    socket.on('mobile-scan', async (data) => {
      try {
        const { sessionId, userAgent } = data;
        
        if (!sessionId) {
          socket.emit('error', { message: 'Session ID is required' });
          return;
        }

        const redisClient = getRedisClient();
        const sessionData = await redisClient.get(`qr_session:${sessionId}`);
        
        if (!sessionData) {
          socket.emit('error', { message: 'Session not found or expired' });
          return;
        }

        const session = JSON.parse(sessionData);
        
        if (session.status !== 'pending') {
          socket.emit('error', { message: 'Session is not available for scanning' });
          return;
        }

        session.mobileSocketId = socket.id;
        session.status = 'scanned';
        session.userAgent = userAgent;
        
        await redisClient.setEx(
          `qr_session:${sessionId}`, 
          await redisClient.ttl(`qr_session:${sessionId}`),
          JSON.stringify(session)
        );

        socket.join(`qr_session:${sessionId}`);
        
        // Notify browser that QR code was scanned
        io.to(`qr_session:${sessionId}`).emit('qr-scanned', {
          sessionId,
          timestamp: Date.now()
        });
        
        socket.emit('scan-successful', { sessionId });
        
        console.log(`Mobile scanned QR session: ${sessionId}`);
        
      } catch (error) {
        console.error('Error handling mobile scan:', error);
        socket.emit('error', { message: 'Failed to process scan' });
      }
    });

    // Mobile app confirms authentication
    socket.on('confirm-auth', async (data) => {
      try {
        const { sessionId, userToken } = data;
        
        if (!sessionId || !userToken) {
          socket.emit('error', { message: 'Session ID and user token are required' });
          return;
        }

        const redisClient = getRedisClient();
        const sessionData = await redisClient.get(`qr_session:${sessionId}`);
        
        if (!sessionData) {
          socket.emit('error', { message: 'Session not found or expired' });
          return;
        }

        const session = JSON.parse(sessionData);
        
        if (session.status !== 'scanned') {
          socket.emit('error', { message: 'Session is not in the correct state' });
          return;
        }

        session.status = 'authenticated';
        session.userToken = userToken;
        session.authenticatedAt = Date.now();
        
        await redisClient.setEx(
          `qr_session:${sessionId}`, 
          300, // 5 minutes for token exchange
          JSON.stringify(session)
        );

        // Notify browser that authentication is confirmed
        io.to(`qr_session:${sessionId}`).emit('auth-confirmed', {
          sessionId,
          timestamp: session.authenticatedAt
        });
        
        socket.emit('auth-confirmation-sent', { sessionId });
        
        console.log(`Authentication confirmed for session: ${sessionId}`);
        
      } catch (error) {
        console.error('Error confirming authentication:', error);
        socket.emit('error', { message: 'Failed to confirm authentication' });
      }
    });

    // Handle authentication denial
    socket.on('deny-auth', async (data) => {
      try {
        const { sessionId } = data;
        
        if (!sessionId) {
          socket.emit('error', { message: 'Session ID is required' });
          return;
        }

        const redisClient = getRedisClient();
        const sessionData = await redisClient.get(`qr_session:${sessionId}`);
        
        if (!sessionData) {
          socket.emit('error', { message: 'Session not found or expired' });
          return;
        }

        const session = JSON.parse(sessionData);
        session.status = 'denied';
        session.deniedAt = Date.now();
        
        await redisClient.setEx(
          `qr_session:${sessionId}`, 
          60, // Keep for 1 minute for notification
          JSON.stringify(session)
        );

        // Notify browser that authentication was denied
        io.to(`qr_session:${sessionId}`).emit('auth-denied', {
          sessionId,
          timestamp: session.deniedAt
        });
        
        socket.emit('auth-denial-sent', { sessionId });
        
        console.log(`Authentication denied for session: ${sessionId}`);
        
      } catch (error) {
        console.error('Error denying authentication:', error);
        socket.emit('error', { message: 'Failed to deny authentication' });
      }
    });

    socket.on('disconnect', () => {
      console.log(`Client disconnected: ${socket.id}`);
    });
  });
};

module.exports = {
  setupSocketHandlers
};