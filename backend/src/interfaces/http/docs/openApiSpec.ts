export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'LiveCricket API',
    version: '1.0.0',
    description:
      'Real-time cricket match engine, WebSocket replay hub, over predictions, AI-moderated chat, AI commentary, and grounded Ask Match API.',
  },
  servers: [{ url: '/api/v1', description: 'Version 1 API' }],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  paths: {
    '/health': {
      get: {
        summary: 'Liveness & readiness check',
        responses: { '200': { description: 'Healthy status response' } },
      },
    },
    '/auth/signup': {
      post: {
        summary: 'Register a new fan account',
        responses: {
          '201': { description: 'User created with JWT' },
          '400': { description: 'Validation error' },
          '409': { description: 'Email already exists' },
        },
      },
    },
    '/auth/login': {
      post: {
        summary: 'Authenticate user and issue JWT + refresh token',
        responses: {
          '200': { description: 'Authenticated' },
          '401': { description: 'Invalid credentials' },
        },
      },
    },
    '/matches': {
      get: {
        summary: 'List available matches (auto-initializes demo)',
        responses: { '200': { description: 'Match list' } },
      },
    },
    '/matches/{id}': {
      get: {
        summary: 'Fetch match scoreboard, batting/bowling stats, and innings summaries',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Match details' },
          '404': { description: 'Match not found' },
        },
      },
    },
    '/matches/{id}/balls': {
      get: {
        summary: 'Fetch ball-by-ball history (supports ?since=<seq>)',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'since', in: 'query', schema: { type: 'integer' } },
        ],
        responses: { '200': { description: 'Ordered ball feed' } },
      },
    },
    '/predictions': {
      post: {
        summary: 'Submit next-over run bucket prediction (0-5, 6-10, 11+)',
        security: [{ BearerAuth: [] }],
        responses: {
          '201': { description: 'Prediction stored' },
          '400': { description: 'Invalid bucket/over' },
          '409': { description: 'Already predicted' },
          '423': { description: 'Over already locked' },
        },
      },
    },
    '/leaderboard': {
      get: {
        summary: 'Fetch ranked live prediction leaderboard',
        responses: { '200': { description: 'Sorted leaderboard entries' } },
      },
    },
    '/chat': {
      get: {
        summary: 'Fetch approved fan chat history',
        responses: { '200': { description: 'Chat messages' } },
      },
      post: {
        summary: 'Post a fan chat message (5/10s rate limit + AI moderation)',
        security: [{ BearerAuth: [] }],
        responses: {
          '201': { description: 'Approved & broadcast' },
          '422': { description: 'Rejected by moderation' },
          '429': { description: 'Rate limit exceeded' },
        },
      },
    },
    '/matches/{id}/ask': {
      post: {
        summary: 'Ask a grounded natural-language question about the match',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          '200': { description: 'Grounded answer or safe refusal' },
          '400': { description: 'Empty question' },
          '413': { description: 'Prompt too large' },
          '503': { description: 'AI provider unavailable' },
        },
      },
    },
    '/admin/simulate': {
      post: {
        summary: 'Admin simulator control (step, pause, resume, reset)',
        security: [{ BearerAuth: [] }],
        responses: {
          '200': { description: 'Simulator action executed' },
          '403': { description: 'Admin role required' },
        },
      },
    },
  },
};
