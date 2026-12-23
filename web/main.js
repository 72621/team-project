import { createApp } from 'vue'
import App from './App.vue'
import './style.css'
import './proposal/studio.css'
import Room from './proposal/TeamRoom.vue'
const invite = location.hash.match(/^#team=([A-Za-z0-9_-]{43})$/)
if (invite) {
  createApp(Room, { room: { token: invite[1] } }).mount('#app')
} else createApp(App).mount('#app')
