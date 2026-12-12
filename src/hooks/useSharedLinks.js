import { useState, useEffect } from 'react';
import { collection, query, where, onSnapshot, setDoc, doc, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import * as LocalAuthentication from 'expo-local-authentication';
import { Alert } from 'react-native';

function parseDurationMinutes(duration) {
    if (typeof duration !== 'string') return 15;
    const match = duration.trim().match(/^(\d+)\s*([mh])$/i);
    if (!match) return parseInt(duration, 10) || 15;
    const value = parseInt(match[1], 10);
    return match[2].toLowerCase() === 'h' ? value * 60 : value;
}

export const useSharedLinks = (user) => {
    const [showLinkGen, setShowLinkGen] = useState(false);
    const [userType, setUserType] = useState('Guest');
    const [accessType, setAccessType] = useState('View-only');
    const [duration, setDuration] = useState('15m');
    const [generatedLink, setGeneratedLink] = useState('');
    const [pendingRequests, setPendingRequests] = useState([]);

    useEffect(() => {
        if (!user) {
            setPendingRequests([]);
            return;
        }
        const q = query(collection(db, 'shared_links'), where('status', '==', 'awaiting_auth'));
        const unsub = onSnapshot(q, (snapshot) => {
            const requests = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
            setPendingRequests(requests);
        });
        return unsub;
    }, [user]);

    const denyRequest = async (linkId) => {
        try {
            await updateDoc(doc(db, 'shared_links', linkId), { status: 'active', visitorId: null });
        } catch (error) {
            Alert.alert('Error', error?.message || 'Failed to deny request.');
        }
    };

    const approveRequest = async (linkId, data) => {
        try {
            const hasHardware = await LocalAuthentication.hasHardwareAsync();
            const isEnrolled = await LocalAuthentication.isEnrolledAsync();

            if (hasHardware && isEnrolled) {
                const result = await LocalAuthentication.authenticateAsync({
                    promptMessage: `Authorize ${data.userType} Access`,
                    fallbackLabel: 'Enter Passcode',
                });

                if (!result.success) return;
            }

            const expiryDate = new Date();
            const mins = parseDurationMinutes(data.duration);
            expiryDate.setMinutes(expiryDate.getMinutes() + mins);

            await updateDoc(doc(db, 'shared_links', linkId), {
                status: 'authenticated',
                authenticatedAt: new Date().toISOString(),
                expiresAt: expiryDate.toISOString(),
                authenticatedBy: user.email
            });

            Alert.alert('Success', 'Remote link authorized!');
        } catch (error) {
            Alert.alert('Error', error?.message || 'Failed to authorize request.');
        }
    };

    const handleGenerateLink = async () => {
        const linkId = Math.random().toString(36).substring(2, 11);
        const newLink = {
            id: linkId,
            userType,
            accessType,
            duration,
            status: 'active',
            createdAt: new Date().toISOString(),
            createdBy: user.email
        };

        try {
            await setDoc(doc(db, 'shared_links', linkId), newLink);
            const baseUrl = process.env.EXPO_PUBLIC_WEB_URL || 'http://localhost:3000';
            const webUrl = `${baseUrl}/thecodeprism-admin/shared/${linkId}`;
            setGeneratedLink(webUrl);
            Alert.alert('Link Generated', 'Share this link with the user.');
        } catch (error) {
            Alert.alert('Error', 'Failed to generate link.');
        }
    };

    return {
        showLinkGen, setShowLinkGen,
        userType, setUserType,
        accessType, setAccessType,
        duration, setDuration,
        generatedLink, setGeneratedLink,
        handleGenerateLink,
        pendingRequests,
        approveRequest,
        denyRequest
    };
};
