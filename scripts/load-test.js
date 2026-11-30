import { io as Client } from 'socket.io-client';
import { createServer } from 'http';
import { setupWebsocket } from '../src/services/websocket.js';
import { container } from '../src/config/container.js';

// Extremely lightweight token generator for tests bypassing environment overhead
const tokenService = container.getTokenService();

async function runLoadTest(targetConnections = 100, durationMs = 15000) {
  const redisClient = container.getRedis();
  if(!redisClient.isOpen) await redisClient.connect();
  const pub = container.getRedisPubClient();
  if(!pub.isOpen) await pub.connect();
  const sub = container.getRedisSubClient();
  if(!sub.isOpen) await sub.connect();

  const server = createServer();
  const io = setupWebsocket(server, container);
  
  await new Promise((res) => server.listen(0, res));
  const port = server.address().port;
  
  console.log(`🚀 Starting Load Test on port ${port} with ${targetConnections} concurrent WebSockets`);

  const clients = [];
  let successfulConnections = 0;
  let receivedUpdates = 0;
  
  for(let i = 0; i < targetConnections; i++) {
    const token = tokenService.createCapabilityToken({ sessionId: 'load-test', role: 'student' });
    const c = Client(`http://localhost:${port}`, {
      auth: { token },
      transports: ['websocket']
    });
    
    c.on('connect', () => successfulConnections++);
    c.on('update', () => receivedUpdates++);
    
    clients.push(c);
  }

  // Simulate 1000 events/second (across multiple clients)
  const teacherToken = tokenService.createCapabilityToken({ sessionId: 'load-test', role: 'teacher' });
  const teacher = Client(`http://localhost:${port}`, { auth: { token: teacherToken }});

  let eventsFired = 0;
  const interval = setInterval(() => {
     // Fire 10 events every 10ms = 1000 events / sec
     for (let k = 0; k < 10; k++) {
         clients[Math.floor(Math.random() * clients.length)].emit('student:answer', {
            questionId: '550e8400-e29b-41d4-a716-446655440000',
            answer: `ANS-${eventsFired}`,
            timestamp: Date.now()
         });
         eventsFired++;
     }
  }, 10);

  setTimeout(() => {
     clearInterval(interval);
     console.log(`\n📊 LOAD TEST RESULTS:`);
     console.log(`✅ Targets: ${targetConnections} | Connected: ${successfulConnections}`);
     console.log(`🔥 Emitted student:answer events: ${eventsFired}`);
     console.log(`✉️ Received Broadcasts by clients: ${receivedUpdates}`);
     
     clients.forEach(c => c.disconnect());
     teacher.disconnect();
     io.close();
     server.close();
     process.exit(0);
  }, durationMs);
}

// Execute the load test
runLoadTest().catch(console.error);
