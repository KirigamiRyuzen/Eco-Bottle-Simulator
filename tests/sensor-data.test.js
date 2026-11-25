import test from 'node:test';
import assert from 'node:assert/strict';
import {parseIngest,parseMqtt} from '../server/sensor-data.js';
const now=1795642800000;
const raw={node_id:1,type:'raw',event_id:'boot-1-raw',timestamp:now,sample_index:1,temperature:25,moisture:60,soil_adc:1800,mq4_adc:120,temp_status:'NORMAL',mq4_status:'LOW',private_key:'ignore'};
test('raw accepted and secret field stripped',()=>{const x=parseIngest(raw,now);assert.equal(x.node,'ESP1');assert.equal(x.row.timestamp,now);assert.equal(x.row.private_key,undefined)});
test('aggregate requires all fields',()=>{assert.equal(parseIngest({...raw,type:'aggregated'},now),null);assert.ok(parseIngest({...raw,type:'aggregated',ch4_index:30,sample_count:100,daily_sample:1},now))});
test('invalid ID and malformed record rejected',()=>{assert.equal(parseIngest({...raw,node_id:6},now),null);assert.equal(parseIngest({...raw,event_id:'../x'},now),null);assert.equal(parseIngest({...raw,temperature:'25'},now),null)});
test('mqtt raw and heartbeat',()=>{assert.equal(parseMqtt('eco-bottle/ESP1/raw',JSON.stringify(raw),'eco-bottle',now).data.temperature,25);assert.equal(parseMqtt('eco-bottle/ESP1/heartbeat',JSON.stringify({node_id:1,timestamp:now}),'eco-bottle',now).timestamp,now);assert.equal(parseMqtt('eco-bottle/ESP2/raw',JSON.stringify(raw),'eco-bottle',now),null);assert.equal(parseMqtt('eco-bottle/ESP1/raw','bad','eco-bottle',now),null)});
