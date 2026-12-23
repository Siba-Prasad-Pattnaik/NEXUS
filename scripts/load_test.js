// k6 load test: k6 run -e BASE_URL=http://localhost:8000 -e EMAIL=... -e PASSWORD=... scripts/load_test.js
// Credentials come from env; none are committed.
import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = `${__ENV.BASE_URL || 'http://localhost:8000'}/api/v1`;

export const options = {
  vus: 10,
  duration: '1m',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    'http_req_duration{name:calendar_drag}': ['p(95)<100'],
  },
};

export function setup() {
  const res = http.post(`${BASE}/auth/login`, JSON.stringify({ email: __ENV.EMAIL, password: __ENV.PASSWORD }),
    { headers: { 'Content-Type': 'application/json' } });
  check(res, { 'login ok': (r) => r.status === 200 });
  const body = res.json();
  return { token: (body.data || body).access_token };
}

export default function (data) {
  const h = { headers: { Authorization: `Bearer ${data.token}`, 'Content-Type': 'application/json' } };
  const start = new Date(Date.now() + 86400000); start.setMinutes(0, 0, 0);
  const end = new Date(start.getTime() + 1800000);
  const created = http.post(`${BASE}/calendar/events`,
    JSON.stringify({ title: 'k6 event', start_time: start.toISOString(), end_time: end.toISOString() }), h);
  check(created, { 'created': (r) => r.status === 200 || r.status === 201 });
  const ev = created.json();
  const id = (ev.data || ev).id;
  const moved = new Date(start.getTime() + 3600000);
  http.patch(`${BASE}/calendar/events/${id}`,
    JSON.stringify({ start_time: moved.toISOString(), end_time: new Date(moved.getTime() + 1800000).toISOString() }),
    { ...h, tags: { name: 'calendar_drag' } });
  http.get(`${BASE}/my-day`, h);
  http.del(`${BASE}/calendar/events/${id}`, null, h);
  sleep(1);
}
