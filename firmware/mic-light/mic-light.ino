// Mic "On Air" light — Wemos D1 mini (ESP8266) firmware.
//
// Reads text lines from USB serial (115200 baud) and drives a 12 V LED strip through a
// MOSFET module on D5:
//   L        mic is live  -> strip on (fades in)
//   M        mic is muted -> strip off
//   ?        reply with the greeting (lets the Mac confirm the port without a reset)
//   B<n>     set the "on" brightness, 0–1023 (until the next reset)
// If no line arrives for HEARTBEAT_TIMEOUT_MS, the strip turns off (Mac asleep, agent down).
//
// Build and flash: see PLAN.md, step 3.

#include <ESP8266WiFi.h>

// ---- Settings ---------------------------------------------------------------------------

const uint8_t STRIP_PIN = D5;          // MOSFET module TRIG/PWM
const uint8_t BOARD_LED_PIN = LED_BUILTIN;  // D4 / GPIO2, active-low
const bool MIRROR_BOARD_LED = true;    // onboard LED follows the strip (handy on the bench)

const uint16_t PWM_RANGE = 1023;
const uint16_t PWM_FREQ_HZ = 1000;
const uint16_t DEFAULT_ON_LEVEL = 1023;   // tune in step 5, or live with "B<n>"
const uint32_t FADE_MS = 150;
const uint32_t HEARTBEAT_TIMEOUT_MS = 5000;

const char *GREETING = "MICLIGHT 1";

// ---- State ------------------------------------------------------------------------------

uint16_t onLevel = DEFAULT_ON_LEVEL;
bool live = false;
uint32_t lastLineAt = 0;

float fadeFrom = 0, fadeTo = 0, current = 0;  // perceived brightness, 0..1
uint32_t fadeStartedAt = 0;

char line[16];
uint8_t lineLen = 0;

// ---- Output -----------------------------------------------------------------------------

void writeOutput(float brightness) {
  // Square it as a rough gamma curve, so fades and low brightness look even to the eye.
  uint16_t duty = (uint16_t)(brightness * brightness * onLevel + 0.5f);
  analogWrite(STRIP_PIN, duty);
  if (MIRROR_BOARD_LED) digitalWrite(BOARD_LED_PIN, brightness > 0.01f ? LOW : HIGH);
}

void startFade(float target) {
  if (target == fadeTo) return;
  fadeFrom = current;
  fadeTo = target;
  fadeStartedAt = millis();
}

void updateFade() {
  uint32_t elapsed = millis() - fadeStartedAt;
  float t = elapsed >= FADE_MS ? 1.0f : (float)elapsed / FADE_MS;
  float next = fadeFrom + (fadeTo - fadeFrom) * t;
  if (next != current) {
    current = next;
    writeOutput(current);
  }
}

void setLive(bool isLive) {
  live = isLive;
  startFade(isLive ? 1.0f : 0.0f);
}

void bootBlink() {
  for (int i = 0; i < 2; i++) {
    writeOutput(0.5f);
    delay(250);
    writeOutput(0);
    delay(250);
  }
}

// ---- Serial -----------------------------------------------------------------------------

void handleLine(const char *s) {
  lastLineAt = millis();
  switch (s[0]) {
    case 'L': setLive(true); break;
    case 'M': setLive(false); break;
    case '?': Serial.println(GREETING); break;
    case 'B': {
      long n = atol(s + 1);
      if (n >= 0 && n <= PWM_RANGE) {
        onLevel = (uint16_t)n;
        writeOutput(current);
        Serial.printf("B %u\n", onLevel);
      }
      break;
    }
    default: break;  // ignore anything else
  }
}

void readSerial() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (lineLen > 0) {
        line[lineLen] = '\0';
        handleLine(line);
        lineLen = 0;
      }
    } else if (lineLen < sizeof(line) - 1) {
      line[lineLen++] = c;
    } else {
      lineLen = 0;  // overlong line: drop it
    }
  }
}

// ---- Main -------------------------------------------------------------------------------

void setup() {
  pinMode(STRIP_PIN, OUTPUT);
  digitalWrite(STRIP_PIN, LOW);
  pinMode(BOARD_LED_PIN, OUTPUT);
  digitalWrite(BOARD_LED_PIN, HIGH);

  WiFi.mode(WIFI_OFF);
  WiFi.forceSleepBegin();

  analogWriteRange(PWM_RANGE);
  analogWriteFreq(PWM_FREQ_HZ);

  Serial.begin(115200);
  Serial.println();
  Serial.println(GREETING);

  bootBlink();
  lastLineAt = millis();
}

void loop() {
  readSerial();
  if (live && millis() - lastLineAt > HEARTBEAT_TIMEOUT_MS) setLive(false);
  updateFade();
  delay(2);
}
