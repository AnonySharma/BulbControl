import React, { useEffect, useRef, useState } from 'react';
import { Linking, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Download } from 'lucide-react-native';
import { APP_VERSION } from '../about';
import WizUdp from '../../modules/wiz-udp';
import type { UpdateInfo } from '../update';

type Props = { info: UpdateInfo | null; onLater: () => void };

/** "A new version is out" card with the release's changelog and an Update button. */
export function UpdateSheet({ info, onLater }: Props) {
  const scroller = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [phase, setPhase] = useState<'idle' | 'downloading' | 'ready' | 'failed'>('idle');
  const [pct, setPct] = useState(0);
  const [msg, setMsg] = useState('');

  useEffect(() => { if (!info) { setPhase('idle'); setPct(0); setMsg(''); } }, [info]);

  // Poll the native download while it runs.
  useEffect(() => {
    if (phase !== 'downloading') return;
    const t = setInterval(async () => {
      try {
        const p = await WizUdp.apkProgress();
        setPct(p.pct);
        if (p.state === 'done') { setPhase('ready'); install(); }
        else if (p.state === 'failed') { setPhase('failed'); setMsg(p.error); }
      } catch { /* try again on the next tick */ }
    }, 400);
    return () => clearInterval(t);
  }, [phase]);

  const install = () => {
    const r = WizUdp.apkInstall();
    if (r === 'permission') setMsg('Allow Glow to install apps in the settings page that opened, then come back and tap Install.');
    else if (r !== 'ok') { setPhase('failed'); setMsg(r); }
    else setMsg('');
  };

  const browser = () => { if (info) Linking.openURL(info.url).catch(() => {}); };

  const go = () => {
    if (!info) return;
    if (phase === 'ready') return install();
    if (!info.apk) return browser();
    setMsg(''); setPct(0);
    const err = WizUdp.apkStart(info.apk, info.sha256);
    if (err) { setPhase('failed'); setMsg(err); } else setPhase('downloading');
  };
  const label = phase === 'downloading' ? `Downloading ${pct}%` : phase === 'ready' ? 'Install' : phase === 'failed' ? 'Try again' : 'Update';
  return (
    <Modal visible={!!info} transparent animationType="fade" onRequestClose={onLater}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onLater} accessibilityLabel="Close update" />
        <View style={styles.card}>
          <View style={styles.badge}><Download size={26} color="#ffd54f" /></View>
          <Text style={styles.title}>Update available</Text>
          <Text style={styles.sub}>Version {info?.version} is out. You have {APP_VERSION}.</Text>

          <Text style={styles.cap}>WHAT'S NEW</Text>
          <ScrollView ref={scroller} style={styles.notes} contentContainerStyle={{ paddingBottom: 4 }}
            onContentSizeChange={() => scroller.current?.scrollTo({ y: 0, animated: false })}>
            {info?.notes.length ? info.notes.map((n, i) => (
              n.kind === 'li' ? (
                <View key={i} style={styles.li}><Text style={styles.dot}>•</Text><Text style={styles.liText}>{n.text}</Text></View>
              ) : (
                <Text key={i} style={n.kind === 'h' ? styles.h : styles.p}>{n.text}</Text>
              )
            )) : <Text style={styles.p}>No release notes were written for this version.</Text>}
          </ScrollView>

          <View style={styles.row}>
            <Pressable style={styles.later} onPress={onLater} accessibilityRole="button"><Text style={styles.laterText}>Later</Text></Pressable>
            <Pressable style={[styles.update, phase === 'downloading' && { opacity: 0.6 }]} disabled={phase === 'downloading'} onPress={go} accessibilityRole="button" accessibilityLabel="Download and install the update">
              <Text style={styles.updateText}>{label}</Text>
            </Pressable>
          </View>
          {phase === 'downloading' && <View style={styles.bar}><View style={[styles.fill, { width: `${pct}%` }]} /></View>}
          <Text style={styles.hint}>{msg || 'Downloads inside Glow, then Android asks you to confirm the install. Your bulbs and favourites stay.'}</Text>
          {phase === 'failed' && !!info && <Pressable onPress={browser} accessibilityRole="button"><Text style={styles.link}>Open the release page instead</Text></Pressable>}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: '#1c1c20', borderRadius: 24, padding: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', maxHeight: '86%' },
  badge: { width: 52, height: 52, borderRadius: 16, backgroundColor: '#2a2a30', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { color: '#fff', fontSize: 22, fontWeight: '800' },
  sub: { color: '#8b8b95', fontSize: 13, marginTop: 2 },
  cap: { color: '#7d7d88', fontSize: 11, fontWeight: '800', letterSpacing: 1.2, marginTop: 18, marginBottom: 8 },
  notes: { backgroundColor: '#17171b', borderRadius: 16, padding: 14, flexGrow: 0, maxHeight: 260 },
  h: { color: '#fff', fontSize: 14, fontWeight: '700', marginTop: 6, marginBottom: 4 },
  p: { color: '#a9a9b3', fontSize: 13, lineHeight: 19, marginBottom: 4 },
  li: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  dot: { color: '#f59e42', fontSize: 13, lineHeight: 19 },
  liText: { color: '#c9c9d2', fontSize: 13, lineHeight: 19, flex: 1 },
  row: { flexDirection: 'row', gap: 10, marginTop: 18 },
  later: { flex: 1, backgroundColor: '#2a2a30', borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  laterText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  update: { flex: 1.4, backgroundColor: '#fff', borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  updateText: { color: '#000', fontWeight: '800', fontSize: 15 },
  bar: { height: 6, borderRadius: 3, backgroundColor: '#2a2a30', marginTop: 12, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: '#f59e42' },
  link: { color: '#f59e42', fontSize: 12, marginTop: 8, fontWeight: '700' },
  hint: { color: '#6f6f7a', fontSize: 12, lineHeight: 17, marginTop: 12 },
});
