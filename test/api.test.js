import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp, createMemoryStore } from "../src/app.js";

let server;
let baseUrl;

before(async () => {
  const app = createApp(createMemoryStore());
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
});

test("健康检查返回服务状态", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    status: "ok",
    service: "meeting-room-api"
  });
});

test("可以查询会议室并创建预约", async () => {
  const roomsResponse = await fetch(
    `${baseUrl}/api/rooms?date=2035-06-15&startTime=10:00&endTime=11:00`
  );
  const roomsBody = await roomsResponse.json();
  assert.equal(roomsResponse.status, 200);
  assert.equal(roomsBody.rooms.length, 4);
  assert.equal(roomsBody.rooms.every((room) => room.available), true);

  const createResponse = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "haitang",
      date: "2035-06-15",
      startTime: "10:00",
      endTime: "11:00",
      organizer: "测试用户",
      title: "项目评审"
    })
  });
  const createBody = await createResponse.json();

  assert.equal(createResponse.status, 201);
  assert.equal(createBody.reservation.roomName, "海棠厅");

  const listResponse = await fetch(`${baseUrl}/api/reservations?date=2035-06-15`);
  const listBody = await listResponse.json();
  assert.equal(listBody.reservations.length, 1);
  assert.equal(listBody.reservations[0].title, "项目评审");
});

test("拒绝同一会议室的重叠预约", async () => {
  const response = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "haitang",
      date: "2035-06-15",
      startTime: "10:30",
      endTime: "11:30",
      organizer: "另一用户",
      title: "冲突会议"
    })
  });
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.match(body.error, /已被预约/);
});

test("拒绝不合法的时间段", async () => {
  const response = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      roomId: "xinghe",
      date: "2035-06-16",
      startTime: "12:00",
      endTime: "11:00",
      organizer: "测试用户",
      title: "错误时间"
    })
  });

  assert.equal(response.status, 400);
});

async function createReservation(payload) {
  const response = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload)
  });
  const body = await response.json();
  assert.equal(response.status, 201);
  return body.reservation;
}

test("删除预约返回 204 空体并释放会议室时段", async () => {
  const reservation = await createReservation({
    roomId: "haitang",
    date: "2035-06-17",
    startTime: "10:00",
    endTime: "11:00",
    organizer: "测试用户",
    title: "待取消的项目评审"
  });

  const deleteResponse = await fetch(
    `${baseUrl}/api/reservations/${reservation.id}`,
    { method: "DELETE" }
  );
  assert.equal(deleteResponse.status, 204);
  assert.equal(await deleteResponse.text(), "");

  const listResponse = await fetch(`${baseUrl}/api/reservations?date=2035-06-17`);
  const listBody = await listResponse.json();
  assert.equal(
    listBody.reservations.some((item) => item.id === reservation.id),
    false
  );

  const roomsResponse = await fetch(
    `${baseUrl}/api/rooms?date=2035-06-17&startTime=10:00&endTime=11:00`
  );
  const roomsBody = await roomsResponse.json();
  const haitang = roomsBody.rooms.find((room) => room.id === "haitang");
  assert.equal(haitang.available, true);
});

test("删除不存在的预约返回 404", async () => {
  const response = await fetch(
    `${baseUrl}/api/reservations/11111111-1111-4111-8111-111111111111`,
    { method: "DELETE" }
  );
  const body = await response.json();

  assert.equal(response.status, 404);
  assert.equal(body.error, "预约不存在或已取消");
});

test("重复删除同一预约时第二次返回 404", async () => {
  const reservation = await createReservation({
    roomId: "chaoxi",
    date: "2035-06-19",
    startTime: "09:00",
    endTime: "10:00",
    organizer: "测试用户",
    title: "重复删除验证"
  });
  const url = `${baseUrl}/api/reservations/${reservation.id}`;

  const firstResponse = await fetch(url, { method: "DELETE" });
  assert.equal(firstResponse.status, 204);

  const secondResponse = await fetch(url, { method: "DELETE" });
  const secondBody = await secondResponse.json();
  assert.equal(secondResponse.status, 404);
  assert.equal(secondBody.error, "预约不存在或已取消");
});

test("删除一条预约不影响其他预约", async () => {
  const removed = await createReservation({
    roomId: "xinghe",
    date: "2035-06-20",
    startTime: "14:00",
    endTime: "15:00",
    organizer: "测试用户",
    title: "将被取消的预约"
  });
  const kept = await createReservation({
    roomId: "yunshan",
    date: "2035-06-20",
    startTime: "14:00",
    endTime: "15:00",
    organizer: "另一用户",
    title: "保留的预约"
  });

  const deleteResponse = await fetch(
    `${baseUrl}/api/reservations/${removed.id}`,
    { method: "DELETE" }
  );
  assert.equal(deleteResponse.status, 204);

  const listResponse = await fetch(`${baseUrl}/api/reservations?date=2035-06-20`);
  const listBody = await listResponse.json();
  assert.equal(
    listBody.reservations.some((item) => item.id === removed.id),
    false
  );
  assert.equal(
    listBody.reservations.some((item) => item.id === kept.id),
    true
  );

  const roomsResponse = await fetch(
    `${baseUrl}/api/rooms?date=2035-06-20&startTime=14:00&endTime=15:00`
  );
  const roomsBody = await roomsResponse.json();
  const xinghe = roomsBody.rooms.find((room) => room.id === "xinghe");
  const yunshan = roomsBody.rooms.find((room) => room.id === "yunshan");
  assert.equal(xinghe.available, true);
  assert.equal(yunshan.available, false);
});

test("删除后可以重新预约同一会议室和时段", async () => {
  const payload = {
    roomId: "haitang",
    date: "2035-06-21",
    startTime: "10:00",
    endTime: "11:00",
    organizer: "测试用户",
    title: "取消后重新预约"
  };
  const reservation = await createReservation(payload);

  const deleteResponse = await fetch(
    `${baseUrl}/api/reservations/${reservation.id}`,
    { method: "DELETE" }
  );
  assert.equal(deleteResponse.status, 204);

  const rebookResponse = await fetch(`${baseUrl}/api/reservations`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, title: "取消后重新预约成功" })
  });
  const rebookBody = await rebookResponse.json();

  assert.equal(rebookResponse.status, 201);
  assert.equal(rebookBody.reservation.roomId, "haitang");
  assert.equal(rebookBody.reservation.startTime, "10:00");
});

test("预约 ID 缺失或格式不合法返回 400", async () => {
  for (const path of [
    "/api/reservations/not-a-uuid",
    "/api/reservations/1234",
    "/api/reservations"
  ]) {
    const response = await fetch(`${baseUrl}${path}`, { method: "DELETE" });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.error, "预约 ID 格式不正确");
    assert.equal("stack" in body, false);
  }
});
