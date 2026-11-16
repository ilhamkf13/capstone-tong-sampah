#include <WiFi.h>
#include <PubSubClient.h>
#include <TinyGPSPlus.h>
#include <algorithm>

const char* WIFI_SSID = "Kontrapo";
const char* WIFI_PASS = "kolikoli";
const char* MQTT_HOST = "broker.hivemq.com";
// tong lain tinggal ganti ujungnya: tong-2, tong-3, ... web otomatis nampilin
const char* TOPIC = "capstone/tong-sampah/ilhum/tong-1";

// jarak sampah ke sensor (cm). makin deket = makin penuh
const float WARNING_CM = 7.0, PENUH_CM = 5.0;
const uint32_t INTERVAL = 3000;      // ms antar kirim

#define TRIG 5
#define ECHO 6
#define GPS_RX 20  // ke TX GPS
#define GPS_TX 21  // ke RX GPS
#define GPS_BAUD 9600

WiFiClient net;
PubSubClient mqtt(net);
TinyGPSPlus gps;

// median 5 bacaan biar gak loncat-loncat
float bacaJarak() {
  float r[5];
  int n = 0;
  for (int i = 0; i < 5; i++) {
    digitalWrite(TRIG, LOW);
    delayMicroseconds(2);
    digitalWrite(TRIG, HIGH);
    delayMicroseconds(10);
    digitalWrite(TRIG, LOW);
    unsigned long t = pulseIn(ECHO, HIGH, 30000);
    if (t) r[n++] = t * 0.0343 / 2;
    delay(60);
  }
  if (!n) return -1;
  std::sort(r, r + n);
  return r[n / 2];
}

void setup() {
  Serial.begin(115200);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  Serial1.setRxBufferSize(1024);
  Serial1.begin(GPS_BAUD, SERIAL_8N1, GPS_RX, GPS_TX);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  // Super Mini: antena jelek, TX power full bikin WiFi/TCP putus-putus. 8.5dBm cukup buat hotspot deket
  WiFi.setTxPower(WIFI_POWER_8_5dBm);
  mqtt.setServer(MQTT_HOST, 1883);
}

void loop() {
  while (Serial1.available()) gps.encode(Serial1.read());

  static uint32_t wifiOk = 0;
  if (WiFi.status() == WL_CONNECTED) wifiOk = millis();
  else if (millis() - wifiOk > 20000) {
    Serial.println("WiFi putus >20 detik, konek ulang");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASS);
    WiFi.setTxPower(WIFI_POWER_8_5dBm);
    wifiOk = millis();
  }

  static uint32_t lastTry = 0;
  if (WiFi.status() == WL_CONNECTED && !mqtt.connected() && millis() - lastTry > 3000) {
    lastTry = millis();
    String id = "tong-" + String((uint32_t)ESP.getEfuseMac(), HEX);
    if (mqtt.connect(id.c_str())) Serial.println("MQTT konek");
    else {
      IPAddress ip;
      bool dns = WiFi.hostByName(MQTT_HOST, ip);
      Serial.printf("MQTT gagal state=%d dns=%d broker=%s ip_esp=%s dns_server=%s rssi=%d\n", mqtt.state(), dns,
                    ip.toString().c_str(), WiFi.localIP().toString().c_str(), WiFi.dnsIP().toString().c_str(),
                    WiFi.RSSI());
    }
  }
  mqtt.loop();

  static uint32_t last = 0;
  if (millis() - last < INTERVAL) return;
  last = millis();

  float jarak = bacaJarak();
  if (jarak < 0) {
    Serial.println("sensor gak kebaca, cek wiring ECHO/TRIG");
    return;
  }
  const char* status = jarak <= PENUH_CM ? "penuh" : jarak <= WARNING_CM ? "warning" : "aman";

  char lokasi[64] = "\"lat\":null,\"lng\":null";
  if (gps.location.isValid())
    snprintf(lokasi, sizeof lokasi, "\"lat\":%.6f,\"lng\":%.6f", gps.location.lat(), gps.location.lng());

  char buf[200];
  snprintf(buf, sizeof buf, "{\"jarak\":%.1f,\"status\":\"%s\",%s,\"sat\":%d}",
           jarak, status, lokasi, (int)gps.satellites.value());
  Serial.printf("wifi:%d mqtt:%d gps_char:%u %s\n", WiFi.status() == WL_CONNECTED, mqtt.connected(),
                (unsigned)gps.charsProcessed(), buf);
  if (mqtt.connected()) mqtt.publish(TOPIC, buf, true);  // retained: web langsung dapet data terakhir
}
