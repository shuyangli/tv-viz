// Runs on the TV beside the app. WLED's Audio Reactive usermod multicasts a 44-byte
// "sound sync" packet about every 22 ms; a web page cannot open UDP sockets, so this
// service receives them and passes volume and the 16 frequency bands to subscribers.
// Written for the Node 8 that webOS 5 ships.
var Service = require('webos-service')
var dgram = require('dgram')

var SERVICE_ID = 'com.shuyangli.lightshow.audio'
var SYNC_GROUP = '239.0.0.1'
var SYNC_PORT = 11988
var PACKET_LENGTH = 44
var HEADER = '00002'
var VOLUME_OFFSET = 12
var BANDS_OFFSET = 18
var BAND_COUNT = 16

var service = new Service(SERVICE_ID)
var subscribers = {}
var socket = null
var problem = null

function publish(volume, bands) {
  var reply = { returnValue: true, v: volume, b: bands }
  Object.keys(subscribers).forEach(function (token) {
    subscribers[token].respond(reply)
  })
}

function start() {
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

var listen = service.register('listen', function (message) {
  start()
  if (message.isSubscription) subscribers[message.uniqueToken] = message
  message.respond({ returnValue: true, subscribed: true, problem: problem })
})

listen.on('cancel', function (message) {
  delete subscribers[message.uniqueToken]
})
