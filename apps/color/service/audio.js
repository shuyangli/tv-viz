// Runs on the TV beside the app. WLED's Audio Reactive usermod multicasts a 44-byte
// "sound sync" packet about every 22 ms; a web page cannot open UDP sockets, so this
// service receives them and passes volume and the 16 frequency bands to subscribers.
// It also switches the usermod on while anyone is subscribed and off when the last
// subscriber leaves, so the WLED only listens and broadcasts while the show is on.
// Written for the Node 8 that webOS 5 ships.
var Service = require('webos-service')
var dgram = require('dgram')
var http = require('http')

var SERVICE_ID = 'com.shuyangli.lightshow.audio'
var WLED_HOST = '192.168.1.107'
var SYNC_GROUP = '239.0.0.1'
var SYNC_PORT = 11988
var PACKET_LENGTH = 44
var HEADER = '00002'
var VOLUME_OFFSET = 12
var BANDS_OFFSET = 18
var BAND_COUNT = 16
var SWITCH_ATTEMPTS = 4
var SWITCH_RETRY_MS = 1500
var SWITCH_TIMEOUT_MS = 3000

var service = new Service(SERVICE_ID)
var subscribers = {}
var socket = null
var problem = null
var wanted = null
var switching = 0

function publish(volume, bands) {
  var reply = { returnValue: true, v: volume, b: bands }
  Object.keys(subscribers).forEach(function (token) {
    subscribers[token].respond(reply)
  })
}

// Asks the WLED to run or stop its audio processing; `done` receives whether it answered.
function requestSoundSync(on, done) {
  var body = JSON.stringify({ AudioReactive: { enabled: on } })
  var finished = false
  function finish(ok) {
    if (finished) return
    finished = true
    done(ok)
  }
  var request = http.request(
    {
      host: WLED_HOST,
      path: '/json/state',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
    },
    function (response) {
      response.resume()
      response.on('end', function () {
        finish(response.statusCode === 200)
      })
    }
  )
  request.setTimeout(SWITCH_TIMEOUT_MS, function () {
    request.abort()
  })
  request.on('error', function () {
    finish(false)
  })
  request.end(body)
}

// Moves the WLED to the wanted state, retrying a few times; a newer call supersedes an older one.
function setSoundSync(on, done) {
  wanted = on
  var run = ++switching
  var attempt = 0
  function next() {
    if (run !== switching) return
    attempt++
    requestSoundSync(on, function (ok) {
      if (run !== switching) return
      if (ok) problem = null
      else problem = 'WLED at ' + WLED_HOST + ' did not answer'
      if (ok || attempt >= SWITCH_ATTEMPTS) {
        if (done) done()
      } else {
        setTimeout(next, SWITCH_RETRY_MS)
      }
    })
  }
  next()
}

function start() {
  setSoundSync(true)
  if (socket) return
  // Without an activity the TV stops an idle service after a few seconds.
  service.activityManager.create('listen', function () {})
  socket = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  socket.on('error', function (error) {
    problem = String(error)
  })
  socket.on('message', function (message) {
    if (message.length !== PACKET_LENGTH || message.toString('latin1', 0, HEADER.length) !== HEADER) return
    var bands = []
    for (var i = 0; i < BAND_COUNT; i++) bands.push(message[BANDS_OFFSET + i])
    publish(Math.round(message.readFloatLE(VOLUME_OFFSET)), bands)
  })
  socket.bind(SYNC_PORT, function () {
    try {
      socket.addMembership(SYNC_GROUP)
    } catch (error) {
      problem = String(error)
    }
  })
}

// With nobody listening the WLED is switched off and the service ends; the TV starts it
// again on the next call.
function stop() {
  setSoundSync(false, function () {
    if (wanted === false) process.exit(0)
  })
}

var listen = service.register('listen', function (message) {
  start()
  if (message.isSubscription) subscribers[message.uniqueToken] = message
  message.respond({ returnValue: true, subscribed: true, problem: problem })
})

listen.on('cancel', function (message) {
  delete subscribers[message.uniqueToken]
  if (Object.keys(subscribers).length === 0) stop()
})
