import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ExternalLink, Search, X } from 'lucide-react-native';

const WIZ_APP = 'https://play.google.com/store/apps/details?id=com.wizconnected.wiz2';

type Props = {
  visible: boolean;
  bottomInset: number;
  onClose: () => void;
  /** Runs a network scan and resolves to how many bulbs were newly added. */
  onScan: () => Promise<number>;
};

const STEPS = [
  ['Switch on the new bulb', 'Screw it in and turn it on. A new or reset bulb slowly pulses to show it is waiting for Wi-Fi.'],
  ['Connect it to Wi-Fi with the WiZ app', 'This one step needs the official WiZ app, because WiZ encrypts how the Wi-Fi password is sent to the bulb. Use the same Wi-Fi as this phone, and leave "Allow local communication" on.'],
  ['Find it in Glow', 'Come back here and tap Find bulbs. After that, Glow controls it on its own.'],
] as const;

/** Step-by-step guide for getting a brand-new bulb onto Wi-Fi, then into Glow. */
export function AddBulbGuide({ visible, bottomInset, onClose, onScan }: Props) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  useEffect(() => { if (visible) setResult(null); }, [visible]);

  const find = async () => {
    setBusy(true);
    try {
      const n = await onScan();
      setResult(n > 0 ? `Found ${n} new bulb${n > 1 ? 's' : ''}. It's in your list now.` :
        'No new bulbs yet. Check it finished setting up in the WiZ app, then try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: 20 + bottomInset }]}>
        <View style={styles.headRow}>
          <Text style={styles.title}>Add a new bulb</Text>
          <Pressable hitSlop={12} onPress={onClose} style={styles.close}><X size={18} color="#fff" /></Pressable>
        </View>

        {STEPS.map(([h, body], i) => (
          <View key={h} style={styles.step}>
            <View style={styles.num}><Text style={styles.numText}>{i + 1}</Text></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.stepTitle}>{h}</Text>
              <Text style={styles.stepBody}>{body}</Text>
              {i === 1 && (
                <Pressable style={styles.linkBtn} onPress={() => Linking.openURL(WIZ_APP).catch(() => {})}>
                  <ExternalLink size={15} color="#82b1ff" />
                  <Text style={styles.link}>Get the WiZ app</Text>
                </Pressable>
              )}
            </View>
          </View>
        ))}

        {result && <Text style={styles.result}>{result}</Text>}
        <Pressable style={styles.primary} onPress={find} disabled={busy}>
          {busy ? <ActivityIndicator color="#000" /> : (
            <>
              <Search size={18} color="#000" strokeWidth={2.6} />
              <Text style={styles.primaryText}>Find bulbs</Text>
            </>
          )}
        </Pressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: '#17171b', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 22 },
  headRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  title: { flex: 1, color: '#fff', fontSize: 21, fontWeight: '800' },
  close: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  step: { flexDirection: 'row', gap: 14, marginTop: 16 },
  num: { width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(130,177,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  numText: { color: '#82b1ff', fontWeight: '800' },
  stepTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  stepBody: { color: '#9a9aa4', fontSize: 13.5, lineHeight: 19, marginTop: 3 },
  linkBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  link: { color: '#82b1ff', fontWeight: '700' },
  result: { color: '#e0e0e6', textAlign: 'center', marginTop: 18, fontSize: 14 },
  primary: { flexDirection: 'row', gap: 8, backgroundColor: '#fff', borderRadius: 18, height: 54, alignItems: 'center',
             justifyContent: 'center', marginTop: 18 },
  primaryText: { color: '#000', fontWeight: '800', fontSize: 16 },
});
