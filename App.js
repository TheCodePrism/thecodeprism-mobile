import React, { useState, useEffect } from 'react';
import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';
import { useCameraPermissions } from 'expo-camera';
import { onSnapshot, doc, collection, query, where, Timestamp } from 'firebase/firestore';
import { db } from './firebase';
import * as LocalAuthentication from 'expo-local-authentication';

// Services
import { setupNotificationHandler, registerForPushNotificationsAsync, savePushTokenToFirestore } from './src/services/notificationService';
import { loginAdmin, logoutAdmin, updateAdminPanelStatus, adjustSessionTime, terminateSession, authenticateAdminSession, updateThemeSettings, updateAdminPassword } from './src/services/authService';

// Hooks
import { useAuth } from './src/hooks/useAuth';
import { useSessions } from './src/hooks/useSessions';
import { useSharedLinks } from './src/hooks/useSharedLinks';

// Components
import { LoginView } from './src/components/LoginView';
import { ScannerView } from './src/components/ScannerView';
import { AdminDashboard } from './src/components/AdminDashboard';
import { SettingsView } from './src/components/SettingsView';

setupNotificationHandler();

export default function App() {
  const { user, loading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [isAdminEnabled, setIsAdminEnabled] = useState(false);
  const [isScannerActive, setIsScannerActive] = useState(false);
  const [isSettingsActive, setIsSettingsActive] = useState(false);
  const [permission, requestPermission] = useCameraPermissions();
  const [scanned, setScanned] = useState(false);

  const activeSessions = useSessions(user);
  const sharedLinksProps = useSharedLinks(user);
  const [themeSettings, setThemeSettings] = useState(null);
  const [recentVisitorsCount, setRecentVisitorsCount] = useState(0);

  useEffect(() => {
    // Listen for remote toggle changes (e.g. from web logout)
    const unsub = onSnapshot(doc(db, 'config', 'admin_status'), (doc) => {
      if (doc.exists()) {
        setIsAdminEnabled(doc.data().remoteEnabled);
      }
    });

    const themeUnsub = onSnapshot(doc(db, 'config', 'profile_data'), (doc) => {
      if (doc.exists()) {
        setThemeSettings(doc.data().theme || {});
      }
    });

    return () => {
      unsub();
      themeUnsub();
    };
  }, []);

  useEffect(() => {
    if (user) {
      registerForPushNotificationsAsync().then(token => {
        if (token) savePushTokenToFirestore(token);
      });

      const yesterday = Timestamp.fromDate(new Date(Date.now() - 24 * 60 * 60 * 1000));
      const analyticsQuery = query(collection(db, 'analytics'), where('timestamp', '>=', yesterday));
      const analyticsUnsub = onSnapshot(analyticsQuery, (snap) => {
        setRecentVisitorsCount(snap.size);
      }, () => {});

      return () => analyticsUnsub();
    } else {
      setRecentVisitorsCount(0);
    }
  }, [user]);

  const handleLogin = async () => {
    if (!email || !password) return;
    setIsLoggingIn(true);
    try {
      await loginAdmin(email, password);
    } catch (error) {
      Alert.alert('Login Error', error.message);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logoutAdmin();
    setIsAdminEnabled(false);
  };

  const handleBarCodeScanned = async ({ data }) => {
    if (scanned) return;
    setScanned(true);
    try {
      let parsed;
      try {
        parsed = JSON.parse(data);
      } catch {
        Alert.alert('Invalid QR Code', 'This QR code is not a valid TheCodePrism authentication token.');
        return;
      }

      const { qrId, action } = parsed || {};
      if (action !== 'authenticate_admin' || !qrId || typeof qrId !== 'string') {
        Alert.alert('Unsupported QR Code', 'Please scan the Admin Panel authentication QR code.');
        return;
      }

      // Biometric Check
      const hasHardware = await LocalAuthentication.hasHardwareAsync();
      const isEnrolled = await LocalAuthentication.isEnrolledAsync();

      if (hasHardware && isEnrolled) {
        const result = await LocalAuthentication.authenticateAsync({
          promptMessage: 'Authenticate to access Admin Panel',
          fallbackLabel: 'Enter Passcode',
        });

        if (!result.success) {
          Alert.alert('Authentication Failed', 'Biometric verification required.');
          return;
        }
      }

      await authenticateAdminSession(qrId, user.email);
      Alert.alert('Success', 'Admin panel authenticated for 1 hour!');
      setIsScannerActive(false);
    } catch (error) {
      Alert.alert('Authentication Error', error?.message || 'Failed to authenticate session. Ensure the QR code is still active.');
    } finally {
      setTimeout(() => setScanned(false), 3000);
    }
  };

  const handleOpenScanner = async () => {
    if (!permission || !permission.granted) {
      const result = await requestPermission();
      if (!result.granted) {
        Alert.alert('Permission Required', 'Camera access is needed to scan QR codes.');
        return;
      }
    }
    setIsScannerActive(true);
  };

  if (loading || isLoggingIn) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color="#4facfe" />
      </View>
    );
  }

  if (!user) {
    return (
      <LoginView
        email={email} setEmail={setEmail}
        password={password} setPassword={setPassword}
        handleLogin={handleLogin}
      />
    );
  }

  if (isScannerActive) {
    return (
      <ScannerView
        scanned={scanned}
        handleBarCodeScanned={handleBarCodeScanned}
        setIsScannerActive={setIsScannerActive}
      />
    );
  }

  if (isSettingsActive) {
    return (
      <SettingsView
        onBack={() => setIsSettingsActive(false)}
        themeSettings={themeSettings}
        handleUpdateTheme={updateThemeSettings}
        handleUpdatePassword={updateAdminPassword}
      />
    );
  }

  return (
    <AdminDashboard
      user={user}
      isAdminEnabled={isAdminEnabled}
      handleToggleAdmin={updateAdminPanelStatus}
      handleOpenScanner={handleOpenScanner}
      activeSessions={activeSessions}
      handleTerminateSession={terminateSession}
      handleAdjustTime={adjustSessionTime}
      sharedLinksProps={sharedLinksProps}
      recentVisitorsCount={recentVisitorsCount}
      handleLogout={handleLogout}
      themeSettings={themeSettings}
      handleUpdateTheme={updateThemeSettings}
      onOpenSettings={() => setIsSettingsActive(true)}
    />
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0a0a0a',
    alignItems: 'center',
    justifyContent: 'center',
  }
});
