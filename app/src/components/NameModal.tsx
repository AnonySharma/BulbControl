import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

type Props = {
  visible: boolean;
  title: string;
  initial?: string;
  confirmLabel?: string;
  placeholder?: string;
  numeric?: boolean;
  onCancel: () => void;
  onSubmit: (name: string) => void;
};

/** Android has no Alert.prompt, so this is a small text-entry dialog. */
export function NameModal({ visible, title, initial = '', confirmLabel = 'Save', placeholder = 'Name', numeric, onCancel, onSubmit }: Props) {
  const [text, setText] = useState(initial);
  useEffect(() => { if (visible) setText(initial); }, [visible, initial]);
  const submit = () => { const t = text.trim(); if (t) onSubmit(t.slice(0, 30)); };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} />
        <View style={styles.card}>
          <Text style={styles.title}>{title}</Text>
          <TextInput
            value={text}
            onChangeText={setText}
            autoFocus
            placeholder={placeholder}
            keyboardType={numeric ? 'number-pad' : 'default'}
            placeholderTextColor="#777"
            style={styles.input}
            onSubmitEditing={submit}
            returnKeyType="done"
            maxLength={30}
          />
          <View style={styles.row}>
            <Pressable onPress={onCancel} style={styles.btn}><Text style={styles.btnText}>Cancel</Text></Pressable>
            <Pressable onPress={submit} style={[styles.btn, styles.primary]}><Text style={[styles.btnText, { color: '#000' }]}>{confirmLabel}</Text></Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 28 },
  card: { backgroundColor: '#1c1c20', borderRadius: 24, padding: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  title: { color: '#fff', fontSize: 18, fontWeight: '700', marginBottom: 14 },
  input: { backgroundColor: '#2a2a30', color: '#fff', borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, fontSize: 16 },
  row: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 18 },
  btn: { paddingVertical: 11, paddingHorizontal: 18, borderRadius: 12, backgroundColor: '#2a2a30' },
  primary: { backgroundColor: '#fff' },
  danger: { backgroundColor: '#e5484d' },
  message: { color: '#9a9aa4', fontSize: 14, lineHeight: 20, marginTop: -6 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});

type ConfirmProps = {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

/** Yes/no dialog in the same style as NameModal (replaces the stock Android Alert). */
export function ConfirmModal({ visible, title, message, confirmLabel, destructive, onCancel, onConfirm }: ConfirmProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} />
        <View style={styles.card}>
          <Text style={[styles.title, !message && { marginBottom: 0 }]}>{title}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <View style={styles.row}>
            <Pressable onPress={onCancel} style={styles.btn}><Text style={styles.btnText}>Cancel</Text></Pressable>
            <Pressable onPress={onConfirm} style={[styles.btn, destructive ? styles.danger : styles.primary]}>
              <Text style={[styles.btnText, { color: destructive ? '#fff' : '#000' }]}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}
