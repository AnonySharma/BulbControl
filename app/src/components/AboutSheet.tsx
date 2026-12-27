import React, { useState } from 'react';
import { Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Code2, Lightbulb, RefreshCw, ShieldCheck, User } from 'lucide-react-native';
import { APP_VERSION, AUTHOR, AUTHOR_URL, REPO_URL } from '../about';
import { checkForUpdate, type UpdateInfo } from '../update';

type Props = { visible: boolean; onClose: () => void; onUpdate: (u: UpdateInfo) => void };

const FACTS = [
  'No account, no cloud, no analytics.',
  'The only internet use is checking GitHub for a newer version when the app opens, and downloading it if you tap Update.',
  'Talks to your bulbs directly over your Wi-Fi.',
  'The microphone is used only while Music mode is on, and the sound is never recorded or sent anywhere.',
];

/** Small About card: what Glow is, who made it, and the privacy facts in plain words. */
export function AboutSheet({ visible, onClose, onUpdate }: Props) {
  const [status, setStatus] = useState('');
  const check = async () => {
    setStatus('Checking...');
    try {
      const u = await checkForUpdate();
      if (u) { setStatus(''); onClose(); onUpdate(u); } else setStatus('You have the latest version.');
    } catch { setStatus('Could not reach GitHub. Check your connection.'); }
  };
  const open = (url: string) => Linking.openURL(url).catch(() => {});
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close About" />
        <View style={styles.card}>
          <View style={styles.badge}><Lightbulb size={30} color="#ffd54f" /></View>
          <Text style={styles.title}>Glow</Text>
          <Text style={styles.sub}>Version {APP_VERSION}</Text>
          <Text style={styles.body}>Control Philips WiZ bulbs from your phone, straight over your local network.</Text>

          <View style={styles.facts}>
            {FACTS.map(f => (
              <View key={f} style={styles.factRow}>
                <ShieldCheck size={16} color="#3ddc84" style={{ marginTop: 2 }} />
                <Text style={styles.fact}>{f}</Text>
              </View>
            ))}
          </View>

          <Pressable style={styles.link} onPress={() => open(AUTHOR_URL)} accessibilityRole="link" accessibilityLabel={`Made by ${AUTHOR}`}>
            <User size={18} color="#82b1ff" />
            <Text style={styles.linkText}>Made by {AUTHOR}</Text>
          </Pressable>
          <Pressable style={styles.link} onPress={() => open(REPO_URL)} accessibilityRole="link" accessibilityLabel="Source code on GitHub">
            <Code2 size={18} color="#82b1ff" />
            <Text style={styles.linkText}>Source code on GitHub</Text>
          </Pressable>

          <Pressable style={styles.link} onPress={check} accessibilityRole="button" accessibilityLabel="Check for updates">
            <RefreshCw size={18} color="#82b1ff" />
            <Text style={styles.linkText}>Check for updates</Text>
          </Pressable>
          {status ? <Text style={styles.status}>{status}</Text> : null}

          <Pressable style={styles.close} onPress={onClose} accessibilityRole="button">
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 24 },
  card: { backgroundColor: '#1c1c20', borderRadius: 24, padding: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  badge: { width: 56, height: 56, borderRadius: 18, backgroundColor: '#2a2a30', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  title: { color: '#fff', fontSize: 24, fontWeight: '800' },
  sub: { color: '#8b8b95', fontSize: 13, marginTop: 2 },
  body: { color: '#c9c9d2', fontSize: 15, lineHeight: 21, marginTop: 12 },
  facts: { marginTop: 16, gap: 8, backgroundColor: '#17171b', borderRadius: 16, padding: 14 },
  factRow: { flexDirection: 'row', gap: 10 },
  fact: { color: '#a9a9b3', fontSize: 13, lineHeight: 19, flex: 1 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  linkText: { color: '#82b1ff', fontSize: 15, fontWeight: '600' },
  status: { color: '#8b8b95', fontSize: 13, marginTop: -4, marginBottom: 6, marginLeft: 28 },
  close: { marginTop: 8, backgroundColor: '#fff', borderRadius: 14, paddingVertical: 13, alignItems: 'center' },
  closeText: { color: '#000', fontWeight: '800', fontSize: 15 },
});
