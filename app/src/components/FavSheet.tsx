import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { ChevronLeft, ChevronRight, LayoutGrid, Pencil, Trash2 } from 'lucide-react-native';

type Props = {
  visible: boolean;
  name: string;
  colors: [string, string, ...string[]];
  index: number;
  count: number;
  bottomInset: number;
  onClose: () => void;
  onRename: () => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
};

/** Bottom sheet shown on long-press of a favourite: rename, reorder, delete. */
export function FavSheet({ visible, name, colors, index, count, bottomInset, onClose, onRename, onMove, onDelete }: Props) {
  const canLeft = index > 0;
  const canRight = index < count - 1;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: 20 + bottomInset }]}>
        <View style={styles.grabber} />
        <View style={styles.header}>
          <LinearGradient colors={colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.swatch} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>{name}</Text>
            <Text style={styles.sub}>Favourite {index + 1} of {count}</Text>
          </View>
        </View>

        <Pressable style={styles.action} onPress={onRename}>
          <Pencil size={20} color="#fff" />
          <Text style={styles.actionText}>Rename</Text>
        </Pressable>

        <View style={styles.action}>
          <LayoutGrid size={20} color="#fff" />
          <Text style={[styles.actionText, { flex: 1 }]}>Position</Text>
          <Pressable disabled={!canLeft} onPress={() => onMove(-1)} hitSlop={6}
            style={[styles.move, !canLeft && styles.moveOff]}>
            <ChevronLeft size={22} color="#fff" />
          </Pressable>
          <Pressable disabled={!canRight} onPress={() => onMove(1)} hitSlop={6}
            style={[styles.move, !canRight && styles.moveOff]}>
            <ChevronRight size={22} color="#fff" />
          </Pressable>
        </View>

        <Pressable style={styles.action} onPress={onDelete}>
          <Trash2 size={20} color="#ff6b6b" />
          <Text style={[styles.actionText, { color: '#ff6b6b' }]}>Delete</Text>
        </Pressable>

        <Text style={styles.hint}>Your first three favourites appear on the home-screen widget.</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: '#17171b', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingTop: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.2)', marginBottom: 16 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 14 },
  swatch: { width: 48, height: 48, borderRadius: 24 },
  name: { color: '#fff', fontSize: 19, fontWeight: '800' },
  sub: { color: '#8b8b95', fontSize: 13, marginTop: 2 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, height: 56, borderRadius: 18,
            backgroundColor: 'rgba(255,255,255,0.05)', marginTop: 8 },
  actionText: { color: '#fff', fontSize: 16, fontWeight: '600' },
  move: { width: 44, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  moveOff: { opacity: 0.3 },
  hint: { color: '#6f6f78', fontSize: 12, textAlign: 'center', marginTop: 16 },
});
