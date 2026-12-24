// k6 script (see README.md in this folder). 20 users go through the control
// routes for 5 minutes; the test fails when the p95 of any route reaches 150 ms.
import { check, sleep } from 'k6';
import http from 'k6/http';

const BASE_URL = __ENV.BASE_URL || 'http://nestjs-api:3000';
const tokens = JSON.parse(open('./.data/tokens.json'));
const file = open('./.data/small.mp4', 'b');

const ROUTES = ['start', 'resume', 'complete', 'query'];

export const options = {
  vus: 20,
  duration: __ENV.DURATION || '5m',
  summaryTrendStats: ['count', 'med', 'p(95)', 'p(99)', 'max'],
  thresholds: Object.fromEntries([
    ...ROUTES.map((route) => [`http_req_duration{route:${route}}`, ['p(95)<150']]),
    ['checks', ['rate>0.99']],
  ]),
};

function params(route) {
  return {
    headers: {
      Authorization: `Bearer ${tokens[__VU - 1]}`,
      'Content-Type': 'application/json',
    },
    tags: { route },
  };
}

export default function () {
  const started = http.post(
    `${BASE_URL}/videos`,
    JSON.stringify({
      title: 'Load test',
      file_name: 'small.mp4',
      content_type: 'video/mp4',
      size_bytes: file.byteLength,
    }),
    params('start'),
  );
  if (!check(started, { 'start is 201': (res) => res.status === 201 })) {
    sleep(5);
    return;
  }
  const video = `${BASE_URL}/videos/${started.json('video.public_id')}`;
  sleep(1);

  const resumed = http.get(`${video}/upload`, params('resume'));
  check(resumed, { 'resume is 200': (res) => res.status === 200 });
  const stored = http.put(resumed.json('pending_parts.0.url'), file, {
    tags: { route: 'storage' },
  });
  check(stored, { 'part is stored': (res) => res.status === 200 });

  const completed = http.post(`${video}/upload/completion`, null, params('complete'));
  check(completed, { 'complete is 202': (res) => res.status === 202 });

  for (let i = 0; i < 2; i++) {
    sleep(2);
    const queried = http.get(video, params('query'));
    check(queried, { 'query is 200': (res) => res.status === 200 });
  }
}
