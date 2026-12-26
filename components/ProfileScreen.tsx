import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Image, Linking, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import AppDialog from './AppDialog';
import { fetchProfile, ProfileDetails, updateProfile, uploadProfileImage, UserProfile } from '../api/profile';
import { BookingListItem, fetchBookings } from '../api/requests';
import { fetchSavedWorkers } from '../api/workers';
import { appHeaderButton, colors, radii, shadows, spacing } from '../theme';
import LogoutConfirmModal from './LogoutConfirmModal';
import { FieldError, MotionPressable } from './ui';
import PhotoSourceDialog from './PhotoSourceDialog';
import MyFarmsScreen from './MyFarmsScreen';

const Pressable = MotionPressable;

type Props = {
  userId: string;
  phone: string;
  onBack: () => void;
  onProfileChange: (profile: UserProfile) => void;
  onSignOut: () => Promise<void>;
  onOpenBookings: () => void;
  onOpenSavedWorkers: () => void;
  onOpenReviews: () => void;
  onOpenHelpSupport: () => void;
  onOpenReportSupport: () => void;
  onOpenAccountSettings: () => void;
  onSwitchRole?: () => void;
};

type FarmerActivity = {
  bookings: number;
  workersHired: number;
  savedWorkers: number;
  recentBookings: Array<{ month: string; count: number }>;
};

function Icon({ name, size = 18, color = colors.primary }: { name: keyof typeof Ionicons.glyphMap; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

export default function ProfileScreen({ userId, phone, onBack, onProfileChange, onSignOut, onOpenBookings, onOpenSavedWorkers, onOpenReviews, onOpenHelpSupport, onOpenReportSupport, onOpenAccountSettings, onSwitchRole }: Props) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [draft, setDraft] = useState<ProfileDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [managingFarms, setManagingFarms] = useState(false);
  const [selectedImage, setSelectedImage] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [photoSourceOpen, setPhotoSourceOpen] = useState(false);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState('');
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ firstName?: string; lastName?: string; roles?: string; homeAddress?: string }>({});
  const [mapDialog, setMapDialog] = useState<{ title: string; message: string } | null>(null);
  const [activity, setActivity] = useState<FarmerActivity | null>(null);
  const [activityLoading, setActivityLoading] = useState(true);
  const [activityError, setActivityError] = useState('');
  const [activityReloadKey, setActivityReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetchProfile(userId)
      .then((userProfile) => {
        if (!active) return;
        setProfile(userProfile);
        onProfileChange(userProfile);
      })
      .catch(() => {
        if (active) setError('Could not load your profile. Check your connection and try again.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [userId, onProfileChange]);

  useEffect(() => {
    let active = true;
    setActivity(null);
    setActivityLoading(true);
    setActivityError('');
    Promise.all([
      fetchBookings(userId, 'farmer', 'upcoming'),
      fetchBookings(userId, 'farmer', 'pending'),
      fetchBookings(userId, 'farmer', 'past'),
      fetchSavedWorkers(userId),
    ])
      .then(([upcoming, pending, past, savedWorkers]) => {
        if (active) setActivity(summarizeFarmerActivity(
          [upcoming, pending, past],
          savedWorkers.filter((worker) => worker.saved).length,
        ));
      })
      .catch((loadError) => {
        if (active) setActivityError(loadError instanceof Error
          ? `Could not load farmer activity: ${loadError.message}`
          : 'Could not load farmer activity.');
      })
      .finally(() => { if (active) setActivityLoading(false); });
    return () => { active = false; };
  }, [userId, activityReloadKey]);

  function beginProfileEdit() {
    if (!profile) return;
    setDraft({
      firstName: profile.firstName,
      lastName: profile.lastName,
      email: profile.email,
      homeAddress: profile.homeAddress,
      homeAddressMapLink: profile.homeAddressMapLink,
      homeLatitude: profile.homeLatitude,
      homeLongitude: profile.homeLongitude,
      profileImageUrl: profile.profileImageUrl,
      roles: [...profile.roles],
      preferredLanguage: profile.preferredLanguage,
      onboardingComplete: profile.onboardingComplete,
      labourSkills: [...profile.labourSkills],
      labourArea: profile.labourArea,
      labourDailyRate: profile.labourDailyRate,
      labourTravelRadius: profile.labourTravelRadius,
      labourLatitude: null,
      labourLongitude: null,
      labourAvailable: profile.labourAvailable,
      labourAvailableDates: [...profile.labourAvailableDates],
      labourShift: profile.labourShift,
      farms: profile.farms,
    });
    setSelectedImage(null);
    setError('');
    setFieldErrors({});
    setEditingProfile(true);
  }

  async function chooseProfileImage(source: 'camera' | 'library') {
    setError('');
    setPhotoSourceOpen(false);
    try {
      if (Platform.OS !== 'web') {
        const permission = source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setError(source === 'camera'
            ? 'Allow camera access to take a profile image. You can enable it in phone settings.'
            : 'Allow photo library access to choose a profile image.');
          return;
        }
      }
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.8,
        })
        : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.8,
        });
      if (!result.canceled) setSelectedImage(result.assets[0]);
    } catch {
      setError('Could not open your photo library. Please try again.');
    }
  }

  async function saveProfile() {
    if (!draft || !profile) return;
    const nextErrors: { firstName?: string; lastName?: string; roles?: string; homeAddress?: string } = {};
    if (!draft.firstName.trim()) nextErrors.firstName = 'Enter your first name.';
    if (!draft.lastName.trim()) nextErrors.lastName = 'Enter your last name.';
    if (!draft.homeAddress.trim()) nextErrors.homeAddress = 'Add your home address.';
    const homeLocationChanged = draft.homeAddress.trim() !== profile.homeAddress
      || draft.homeLatitude !== profile.homeLatitude || draft.homeLongitude !== profile.homeLongitude
      || draft.homeAddressMapLink !== profile.homeAddressMapLink;
    if (homeLocationChanged && (draft.homeLatitude == null || draft.homeLongitude == null)) {
      nextErrors.homeAddress = 'Select your home location from the suggestions.';
    }
    if (!draft.roles.length) nextErrors.roles = 'Keep at least one account role selected.';
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setError('Fix the highlighted fields to continue.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const profileImageUrl = selectedImage
        ? await uploadProfileImage(userId, selectedImage)
        : draft.profileImageUrl?.trim() || null;
      const savedProfile = await updateProfile(userId, {
        firstName: draft.firstName.trim(),
        lastName: draft.lastName.trim(),
        email: draft.email?.trim() || null,
        roles: draft.roles,
        ...(homeLocationChanged ? {
          homeAddress: draft.homeAddress.trim(),
          homeAddressMapLink: draft.homeAddressMapLink,
          homeLatitude: draft.homeLatitude,
          homeLongitude: draft.homeLongitude,
        } : {}),
        profileImageUrl,
      });
      setProfile(savedProfile);
      onProfileChange(savedProfile);
      setEditingProfile(false);
      setDraft(null);
      setSelectedImage(null);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Your profile or photo could not be saved.');
    } finally {
      setSaving(false);
    }
  }

  async function openMap(mapLink: string | null) {
    if (!mapLink) {
      setMapDialog({ title: 'Map link needed', message: 'Search for and select your farm location to add a map link.' });
      return;
    }
    try {
      await Linking.openURL(mapLink);
    } catch {
      setMapDialog({ title: 'Could not open map', message: 'Check that the saved map link is valid and try again.' });
    }
  }

  async function signOut() {
    setSigningOut(true);
    setSignOutError('');
    try {
      await onSignOut();
    } catch {
      setSignOutError('Could not sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }

  const name = profile ? `${profile.firstName} ${profile.lastName}`.trim() : '';
  const firstFarm = profile?.farms[0];
  const farmAddress = firstFarm?.address || 'Add your farm location';
  const farmMapLink = firstFarm?.mapLink
    || (typeof firstFarm?.latitude === 'number' && typeof firstFarm.longitude === 'number'
      ? `https://www.google.com/maps/search/?api=1&query=${firstFarm.latitude},${firstFarm.longitude}`
      : null)
    || null;
  const maxMonthlyBookings = Math.max(0, ...(activity?.recentBookings.map((item) => item.count) ?? []));
  const avatarImageUrl = editingProfile && draft
    ? selectedImage?.uri ?? draft.profileImageUrl
    : profile?.profileImageUrl;
  const avatarContent = <View style={styles.avatarRing}>
    <LinearGradient colors={['#2563EB', '#38BDF8', '#4F46E5']} style={styles.avatarGradient}>
      <View style={styles.avatarInner}>
        {avatarImageUrl
          ? <Image source={{ uri: avatarImageUrl }} style={styles.avatarImage} />
          : <View style={styles.avatarFallback}><Text style={styles.avatarLetter}>{name.charAt(0).toUpperCase() || 'F'}</Text></View>}
      </View>
    </LinearGradient>
    {editingProfile && <View style={styles.photoPickerBadge}><Icon name="camera" size={13} color="#FFFFFF" /></View>}
  </View>;

  if (managingFarms && profile) return <MyFarmsScreen farmerId={userId} farms={profile.farms}
    onBack={() => setManagingFarms(false)}
    onFarmsChange={(farms) => {
      const next = { ...profile, farms };
      setProfile(next);
      onProfileChange(next);
    }} />;
  return <ScrollView style={styles.page} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
    <View style={styles.headingRow}>
      <View style={styles.headerSlot}>
        <Pressable
          onPress={onBack}
          style={({ pressed }) => [styles.headerIconButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back to farmer app"
          hitSlop={6}
        >
          <Icon name="chevron-back" size={21} color={colors.primary} />
        </Pressable>
      </View>
      <Text style={styles.heading}>My profile</Text>
      <View style={styles.headerEditSlot}>
        {profile && <Pressable
          onPress={() => {
            if (editingProfile) {
              setEditingProfile(false);
              setDraft(null);
              setSelectedImage(null);
              setError('');
            } else {
              beginProfileEdit();
            }
          }}
          style={({ pressed }) => [styles.headerEditButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={editingProfile ? 'Cancel profile edit' : 'Edit profile'}
          hitSlop={6}
        >
          <Icon name={editingProfile ? 'close' : 'pencil'} size={18} color={colors.primary} />
          <Text style={styles.headerEditText}>{editingProfile ? 'Cancel' : 'Edit'}</Text>
        </Pressable>}
      </View>
    </View>

    {loading && <View style={styles.loadingState}><ActivityIndicator color={colors.primary} /><Text style={styles.message}>Loading your profile…</Text></View>}
    {!loading && error && !editingProfile && !profile && <View style={styles.errorBox}>
      <Text style={styles.errorText}>{error}</Text>
      {!profile && <Pressable onPress={() => {
        setLoading(true);
        fetchProfile(userId)
          .then((loaded) => { setProfile(loaded); onProfileChange(loaded); setError(''); })
          .catch(() => setError('Could not load your profile. Check your connection and try again.'))
          .finally(() => setLoading(false));
      }}><Text style={styles.retry}>Try again</Text></Pressable>}
    </View>}

    {!loading && profile && <>
      <View style={styles.heroCard}>
        {editingProfile
          ? <Pressable onPress={() => setPhotoSourceOpen(true)} accessibilityRole="button" accessibilityLabel="Choose profile photo">{avatarContent}</Pressable>
          : avatarContent}
        <View style={styles.identityRow}>
          <Text style={styles.personName} numberOfLines={1}>{name || 'Your name'}</Text>
          <Icon name="checkmark-circle" size={18} />
        </View>
        <View style={styles.memberRow}>
          <View style={styles.roleBadge}><Text style={styles.roleText}>{profile.roles.includes('farmer') ? 'FARMER' : 'MEMBER'}</Text></View>
          <View style={styles.memberDot} />
          <Text style={styles.memberSince}>Member since {formatMemberSince(profile.createdAt)}</Text>
        </View>
        <FarmBanner name={firstFarm?.name || 'Farm location'} address={farmAddress} />
      </View>

      {editingProfile && draft ? <View style={styles.card}>
        <Text style={styles.cardHeading}>Edit profile</Text>
        <View style={styles.formRow}>
          <Field label="First name" value={draft.firstName} onChangeText={(firstName) => { setDraft({ ...draft, firstName }); setFieldErrors((current) => ({ ...current, firstName: undefined })); }} error={fieldErrors.firstName} />
          <Field label="Last name" value={draft.lastName} onChangeText={(lastName) => { setDraft({ ...draft, lastName }); setFieldErrors((current) => ({ ...current, lastName: undefined })); }} error={fieldErrors.lastName} />
        </View>
        <PlaceAutocompleteField
          label="Home address"
          value={draft.homeAddress}
          onChangeText={(homeAddress) => { setFieldErrors((current) => ({ ...current, homeAddress: undefined })); setDraft({
            ...draft,
            homeAddress,
            homeAddressMapLink: null,
            homeLatitude: null,
            homeLongitude: null,
          }); }}
          onSelect={(place) => {
            const homeAddress = place.address;
            setDraft({
              ...draft,
              homeAddress,
              homeAddressMapLink: place.mapLink,
              homeLatitude: place.latitude,
              homeLongitude: place.longitude,
            });
          }}
          hint={draft.homeLatitude !== null && draft.homeLongitude !== null
            ? 'Location selected.'
            : 'Search and select your location.'}
        />
        <FieldError>{fieldErrors.homeAddress}</FieldError>
        <Field label="Email" value={draft.email ?? ''} onChangeText={(email) => setDraft({ ...draft, email })} keyboardType="email-address" autoCapitalize="none" />
        <Text style={styles.fieldLabel}>I am a</Text>
        <View style={styles.roleChoices}>
          {(['farmer', 'labour'] as const).map((role) => {
            const selected = draft.roles.includes(role);
            return <Pressable key={role} style={({ pressed }) => [styles.roleChoice, selected && styles.roleChoiceSelected, pressed && styles.pressed]} onPress={() => { setFieldErrors((current) => ({ ...current, roles: undefined })); setDraft({ ...draft, roles: selected ? draft.roles.filter((item) => item !== role) : [...draft.roles, role] }); }}>
              <Icon name={selected ? 'checkbox' : 'square-outline'} size={16} color={selected ? colors.primary : colors.muted} />
              <Text style={styles.roleChoiceText}>{role === 'labour' ? 'Farm Worker' : 'Farmer'}</Text>
            </Pressable>;
          })}
        </View>
        <FieldError>{fieldErrors.roles}</FieldError>
        <View style={styles.formActions}>
          <Pressable style={styles.cancelButton} onPress={() => { setEditingProfile(false); setDraft(null); setSelectedImage(null); setError(''); }}><Text style={styles.cancelText}>Cancel</Text></Pressable>
          <Pressable style={[styles.saveButton, saving && styles.disabled]} disabled={saving} onPress={saveProfile} accessibilityRole="button" accessibilityLabel="Save profile details">
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveText}>Save details</Text>}
          </Pressable>
        </View>
        {!!error && <Text style={styles.errorText}>{error}</Text>}
      </View> : <>
        <View style={styles.statsRow}>
          <StatCard icon="calendar-outline" label="Bookings" value={activityLoading ? '…' : activity ? String(activity.bookings) : '—'} onPress={onOpenBookings} />
          <StatCard icon="people-outline" label="Workers hired" value={activityLoading ? '…' : activity ? String(activity.workersHired) : '—'} onPress={onOpenBookings} />
          <StatCard icon="bookmark-outline" label="Saved" value={activityLoading ? '…' : activity ? String(activity.savedWorkers) : '—'} onPress={onOpenSavedWorkers} />
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.sectionHeading}><View style={styles.sectionMarker} /><Text style={styles.cardHeading}>Account details</Text></View>
            <View style={styles.verifiedProfile}><View style={styles.verifiedDot} /><Text style={styles.verifiedProfileText}>Phone verified</Text></View>
          </View>
          <AccountRow icon="phone-portrait-outline" label="Mobile" value={phone || profile.phone} trailing={<View style={styles.verifiedBadge}><Icon name="checkmark-circle-outline" size={13} /><Text style={styles.verifiedBadgeText}>VERIFIED</Text></View>} />
          <AccountRow icon="mail-outline" label="Email" value={profile.email || 'Add your email address'} trailing={profile.email ? <Icon name="checkmark-circle" size={17} /> : null} />
          <AccountRow icon="home-outline" label="Home location" value={profile.homeAddress || 'Add your home location'} multiline />
          <Pressable
            style={({ pressed }) => [styles.accountRow, pressed && styles.pressed]}
            onPress={() => setManagingFarms(true)}
            accessibilityRole="button"
            accessibilityLabel="Manage my farms"
          >
            <View style={styles.accountIcon}><Icon name="location-outline" size={19} /></View>
            <View style={styles.accountCopy}>
              <Text style={styles.accountLabel}>My farms</Text>
              <View style={styles.locationValueRow}>
                <Text style={[styles.accountValue, styles.locationAddress]} numberOfLines={1}>{farmAddress}</Text>
                <View style={styles.memberDot} />
                <Text style={[styles.pinStatus, farmMapLink ? styles.pinSet : styles.pinNeeded]}>{farmMapLink ? 'pin set' : 'add pin'}</Text>
              </View>
            </View>
            <View style={styles.rowChevron}><Icon name="chevron-forward" size={16} color={colors.muted} /></View>
          </Pressable>
          <View
            style={styles.accountRow}
            accessibilityRole="text"
            accessibilityLabel={profile.preferredLanguage === 'en' ? 'Language: English' : 'Language: Telugu, coming soon'}
          >
            <View style={styles.accountIcon}><Icon name="globe-outline" size={19} /></View>
            <View style={styles.accountCopy}>
              <Text style={styles.accountLabel}>Language</Text>
              <Text style={styles.accountValue}>{profile.preferredLanguage === 'en' ? 'English' : 'తెలుగు · coming soon'}</Text>
            </View>
            <Text style={[styles.languageStatus, profile.preferredLanguage !== 'en' && styles.languageStatusSoon]}>{profile.preferredLanguage === 'en' ? 'Available' : 'Coming soon'}</Text>
          </View>
          {!!error && <Text style={styles.errorText}>{error}</Text>}
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.sectionHeading}><View style={styles.sectionMarker} /><Text style={styles.cardHeading}>Account & support</Text></View>
            <Text style={styles.sectionHint}>Manage</Text>
          </View>
          {!!onSwitchRole && <ProfileActionRow
            icon="swap-horizontal-outline"
            title={profile.roles.length > 1 ? 'Switch profile' : 'Add another profile'}
            subtitle={profile.roles.length > 1 ? 'Choose farmer or farm worker' : 'Add a farmer or farm worker profile'}
            onPress={onSwitchRole}
            accessibilityLabel={profile.roles.length > 1 ? 'Switch profile' : 'Add another profile'}
          />}
          <ProfileActionRow
            icon="heart"
            title="Saved workers"
            subtitle="Quick access to trusted farmhands"
            meta={activityLoading ? '…' : `${activity?.savedWorkers ?? 0} saved`}
            onPress={onOpenSavedWorkers}
            accessibilityLabel="Open my workers"
          />

          <ProfileActionRow icon="star" title="My reviews" subtitle="See what workers say about you" onPress={onOpenReviews} accessibilityLabel="Open my reviews" />

          <ProfileActionRow icon="help-circle" title="Help & support" subtitle="Get answers or contact Farmhands" onPress={onOpenHelpSupport} accessibilityLabel="Open help and support" />

          <ProfileActionRow icon="flag-outline" title="Report a problem" subtitle="Tell us about an issue or unsafe experience" onPress={onOpenReportSupport} accessibilityLabel="Report a problem" tone="danger" />

          <ProfileActionRow icon="settings-outline" title="Privacy & settings" subtitle="Notifications, policies, and account deletion" onPress={onOpenAccountSettings} accessibilityLabel="Open privacy and settings" />
        </View>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <View style={styles.trendHeading}><View style={styles.trendIcon}><Icon name="trending-up" size={16} /></View><Text style={styles.trendTitle}>Booking activity</Text></View>
            <Text style={styles.count}>Recent bookings</Text>
          </View>
          {!!activityError && <View style={styles.activityErrorRow}>
            <Text style={styles.errorText}>{activityError}</Text>
            <Pressable onPress={() => setActivityReloadKey((key) => key + 1)} accessibilityRole="button" accessibilityLabel="Retry booking activity">
              <Text style={styles.retry}>Retry</Text>
            </Pressable>
          </View>}
          {activityLoading ? <View style={styles.activityLoading}><ActivityIndicator color={colors.primary} /><Text style={styles.activityText}>Loading booking activity…</Text></View>
            : activity && activity.recentBookings.some((item) => item.count > 0) ? <View style={styles.chart}>
              {activity.recentBookings.map((item, index) => {
                const height = item.count === 0 ? 6 : Math.max(12, Math.round(item.count / maxMonthlyBookings * 56));
                return <View key={`${item.month}-${index}`} style={styles.chartColumn} accessibilityLabel={`${item.month}: ${item.count} bookings`}>
                  <View style={[styles.chartBar, { height }, index === activity.recentBookings.length - 1 && styles.chartBarCurrent]} />
                  <Text style={[styles.chartLabel, index === activity.recentBookings.length - 1 && styles.chartLabelCurrent]}>{item.month}</Text>
                </View>;
              })}
            </View> : <Text style={styles.activityText}>{activityError ? 'Booking activity is unavailable.' : 'Your booking trend will appear here as you hire workers.'}</Text>}
        </View>

        <View style={styles.privacy}>
          <View style={styles.privacyIcon}><Icon name="lock-closed" size={16} /></View>
          <Text style={styles.privacyText}>Your contact details stay private. Farmhands only view assigned schedules.</Text>
        </View>
      </>}
    </>}

    <View style={styles.accountActions}>
      {!!signOutError && <Text style={styles.signOutError}>{signOutError}</Text>}
      <Pressable
        style={({ pressed }) => [styles.signOutButton, signingOut && styles.disabled, pressed && !signingOut && styles.pressed]}
        onPress={() => setConfirmSignOut(true)}
        disabled={signingOut}
        accessibilityRole="button"
        accessibilityLabel="Sign out"
      >
        <Icon name="log-out-outline" size={19} color={colors.primary} />
        <Text style={styles.signOutText}>{signingOut ? 'Signing out…' : 'Log out'}</Text>
      </Pressable>
    </View>
    <LogoutConfirmModal
      visible={confirmSignOut}
      loading={signingOut}
      onCancel={() => setConfirmSignOut(false)}
      onConfirm={() => { setConfirmSignOut(false); void signOut(); }}
    />
    <AppDialog
      visible={Boolean(mapDialog)}
      title={mapDialog?.title ?? ''}
      message={mapDialog?.message ?? ''}
      onConfirm={() => setMapDialog(null)}
    />
    <PhotoSourceDialog
      visible={photoSourceOpen}
      onTakePhoto={() => { void chooseProfileImage('camera'); }}
      onChooseGallery={() => { void chooseProfileImage('library'); }}
      onCancel={() => setPhotoSourceOpen(false)}
    />
  </ScrollView>;
}

function Field({ label, value, onChangeText, placeholder, multiline, keyboardType, autoCapitalize, error }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  multiline?: boolean;
  keyboardType?: 'default' | 'decimal-pad' | 'email-address' | 'url';
  autoCapitalize?: 'none' | 'sentences';
  error?: string;
}) {
  return <View style={styles.field}><Text style={styles.fieldLabel}>{label}</Text><AppTextInput
    style={[styles.input, multiline && styles.multiline, Boolean(error) && styles.inputError]}
    value={value}
    onChangeText={onChangeText}
    placeholder={placeholder}
    placeholderTextColor="#64748B"
    multiline={multiline}
    keyboardType={keyboardType}
    autoCapitalize={autoCapitalize}
  /><FieldError>{error}</FieldError></View>;
}

function formatMemberSince(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'recently'
    : date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

function summarizeFarmerActivity(buckets: BookingListItem[][], savedWorkers: number): FarmerActivity {
  const bookings = buckets.flat().filter((item): item is BookingListItem & {
    booking: NonNullable<BookingListItem['booking']>;
  } => item.type === 'booking' && item.booking !== undefined && item.booking.status !== 'cancelled');
  const recentBookings = Array.from({ length: 6 }, (_unused, index) => {
    const date = new Date();
    date.setDate(1);
    date.setMonth(date.getMonth() - 5 + index);
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    return {
      month: date.toLocaleDateString('en-IN', { month: 'short' }),
      count: bookings.filter((item) => item.request.startDate.startsWith(monthKey)).length,
    };
  });
  return {
    bookings: bookings.length,
    workersHired: new Set(bookings.map((item) => item.booking.workerId)).size,
    savedWorkers,
    recentBookings,
  };
}

function StatCard({ icon, label, value, onPress }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  onPress: () => void;
}) {
  return <Pressable style={({ pressed }) => [styles.statCard, pressed && styles.pressed]} onPress={onPress} accessibilityRole="button" accessibilityLabel={`${value} ${label}`}>
    <View style={styles.statIcon}><Icon name={icon} size={17} /></View>
    <Text style={styles.statValue}>{value}</Text>
    <Text style={styles.statLabel}>{label}</Text>
  </Pressable>;
}

function ProfileActionRow({ icon, title, subtitle, meta, tone = 'primary', onPress, accessibilityLabel }: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  meta?: string;
  tone?: 'primary' | 'danger';
  onPress: () => void;
  accessibilityLabel: string;
}) {
  const accent = tone === 'danger' ? colors.danger : colors.primary;
  return <Pressable
    style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel}
  >
    <View style={[styles.actionIcon, tone === 'danger' && styles.actionIconDanger]}>
      <Icon name={icon} size={19} color={accent} />
    </View>
    <View style={styles.actionCopy}>
      <View style={styles.actionTitleRow}>
        <Text style={styles.actionTitle}>{title}</Text>
        {!!meta && <Text style={styles.actionMeta}>{meta}</Text>}
      </View>
      <Text style={styles.actionSubtitle} numberOfLines={1}>{subtitle}</Text>
    </View>
    <View style={styles.rowChevron}><Icon name="chevron-forward" size={16} color={colors.muted} /></View>
  </Pressable>;
}

function AccountRow({ icon, label, value, trailing, multiline = false }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  trailing?: ReactNode;
  multiline?: boolean;
}) {
  return <View style={styles.accountRow}>
    <View style={styles.accountIcon}><Icon name={icon} size={19} /></View>
    <View style={styles.accountCopy}><Text style={styles.accountLabel}>{label}</Text><Text style={styles.accountValue} numberOfLines={multiline ? undefined : 1}>{value}</Text></View>
    {trailing}
  </View>;
}

function FarmBanner({ name, address }: { name: string; address: string }) {
  return <View style={styles.farmBanner} accessibilityLabel={`${name}, ${address}`}>
    <LinearGradient colors={['#9CCB94', '#659A5C', '#315E3B']} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={StyleSheet.absoluteFillObject} />
    <View style={styles.farmSun} />
    <View style={styles.farmHillBack} />
    <View style={styles.farmHillFront} />
    <View style={styles.farmRowOne} />
    <View style={styles.farmRowTwo} />
    <LinearGradient colors={['transparent', 'rgba(15, 23, 42, 0.78)']} locations={[0, 1]} style={styles.farmShade} />
    <View style={styles.farmBannerLabel}>
      <Icon name="leaf" size={15} color="#A7F3D0" />
      <View style={styles.farmBannerCopy}>
        <Text style={styles.farmBannerName} numberOfLines={1}>{name}</Text>
        <Text style={styles.farmBannerAddress} numberOfLines={1}>{address}</Text>
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xxxl },
  headingRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg },
  headerSlot: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
  headerEditSlot: { minWidth: 84, height: 42, alignItems: 'flex-end', justifyContent: 'center' },
  heading: { flex: 1, color: colors.text, fontSize: 30, lineHeight: 37, fontWeight: '800', textAlign: 'center', letterSpacing: -0.8 },
  headerIconButton: { ...appHeaderButton },
  headerEditButton: { ...appHeaderButton, minWidth: 84, height: 42, flexDirection: 'row', gap: 6, paddingHorizontal: 12, backgroundColor: colors.primarySoft },
  headerEditText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  pressed: { transform: [{ scale: 0.98 }] },
  loadingState: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  message: { color: colors.muted, fontSize: 14 },
  errorBox: { backgroundColor: colors.dangerSoft, borderColor: '#FECACA', borderWidth: 1, padding: spacing.lg, borderRadius: radii.md, marginBottom: spacing.lg },
  errorText: { color: colors.danger, fontSize: 12, lineHeight: 18, marginTop: 4 },
  retry: { color: colors.primary, fontSize: 13, fontWeight: '800', marginTop: spacing.sm },
  heroCard: { position: 'relative', overflow: 'hidden', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.xl, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.lg, ...shadows.card },
  avatarRing: { width: 96, height: 96, marginTop: 2, marginBottom: 13, position: 'relative' },
  avatarGradient: { width: 96, height: 96, padding: 4, borderRadius: 48, alignItems: 'center', justifyContent: 'center' },
  avatarInner: { width: 88, height: 88, borderRadius: 44, overflow: 'hidden', borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarImage: { width: '100%', height: '100%' },
  avatarFallback: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  avatarLetter: { color: colors.primary, fontSize: 29, fontWeight: '800' },
  photoPickerBadge: { position: 'absolute', right: 1, bottom: 1, width: 25, height: 25, borderRadius: 13, borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  identityRow: { width: '100%', flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6 },
  personName: { maxWidth: '88%', color: colors.text, fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  memberRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 7, marginBottom: 16 },
  roleBadge: { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: '#D6E4FF', borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 4 },
  roleText: { color: colors.primary, fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
  memberDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: '#CBD5E1' },
  memberSince: { color: colors.muted, fontSize: 11 },
  farmBanner: { width: '100%', height: 108, position: 'relative', overflow: 'hidden', borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border },
  farmSun: { position: 'absolute', top: 12, right: 42, width: 23, height: 23, borderRadius: 12, backgroundColor: '#FDE68A', opacity: 0.95 },
  farmHillBack: { position: 'absolute', top: 35, left: -18, width: '115%', height: 54, borderRadius: 50, backgroundColor: '#79A866', transform: [{ rotate: '-3deg' }] },
  farmHillFront: { position: 'absolute', bottom: -17, left: -16, width: '118%', height: 64, borderRadius: 60, backgroundColor: '#3D7544', transform: [{ rotate: '3deg' }] },
  farmRowOne: { position: 'absolute', left: '16%', bottom: 4, width: '92%', height: 38, borderTopWidth: 2, borderColor: 'rgba(192, 220, 142, 0.8)', transform: [{ rotate: '-12deg' }] },
  farmRowTwo: { position: 'absolute', left: '26%', bottom: -9, width: '90%', height: 39, borderTopWidth: 2, borderColor: 'rgba(192, 220, 142, 0.65)', transform: [{ rotate: '-12deg' }] },
  farmShade: { ...StyleSheet.absoluteFillObject },
  farmBannerLabel: { position: 'absolute', left: 12, right: 12, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 7 },
  farmBannerCopy: { flex: 1 },
  farmBannerName: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  farmBannerAddress: { color: '#E2E8F0', fontSize: 10, marginTop: 1 },
  card: { backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.lg, ...shadows.card },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.md },
  cardHeading: { color: colors.text, fontSize: 14, fontWeight: '800' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionMarker: { width: 6, height: 16, borderRadius: 4, backgroundColor: colors.primary },
  verifiedProfile: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  verifiedDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#10B981' },
  verifiedProfileText: { color: colors.primary, fontSize: 10, fontWeight: '600' },
  sectionHint: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  statsRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.lg },
  statCard: { flex: 1, minWidth: 0, minHeight: 110, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: spacing.sm, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  statIcon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.primarySoft, marginBottom: 5 },
  statValue: { color: colors.text, fontSize: 22, fontWeight: '800' },
  statLabel: { color: colors.muted, fontSize: 10, textAlign: 'center', marginTop: 1 },
  accountRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, marginTop: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.surfaceMuted, backgroundColor: colors.surfaceMuted },
  lastAccountRow: { marginBottom: 1 },
  accountIcon: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  accountCopy: { flex: 1, minWidth: 0 },
  accountLabel: { color: '#94A3B8', fontSize: 10, marginBottom: 2 },
  accountValue: { flexShrink: 1, color: colors.text, fontSize: 12, fontWeight: '600' },
  verifiedBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 5, borderRadius: 12, borderWidth: 1, borderColor: '#BFDBFE', backgroundColor: colors.primarySoft },
  verifiedBadgeText: { color: colors.primary, fontSize: 8, fontWeight: '700' },
  locationValueRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  locationAddress: { flex: 1 },
  pinStatus: { fontSize: 9, fontWeight: '600' },
  pinSet: { color: colors.primary },
  pinNeeded: { color: colors.warning },
  rowChevron: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  roleChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 9, marginBottom: 4 },
  roleChoice: { borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingVertical: 10, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 7 },
  roleChoiceSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  disabledLanguage: { opacity: 0.55 },
  languageStatus: { color: colors.success, fontSize: 10, fontWeight: '700' },
  languageStatusSoon: { color: colors.warning },
  roleChoiceText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  actionRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.surfaceMuted },
  actionIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm, borderWidth: 1, borderColor: '#D6E4FF', backgroundColor: colors.primarySoft },
  actionIconDanger: { borderColor: '#FECACA', backgroundColor: colors.dangerSoft },
  actionCopy: { flex: 1, minWidth: 0 },
  actionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  actionTitle: { flexShrink: 1, color: colors.text, fontSize: 14, fontWeight: '700' },
  actionMeta: { color: colors.primary, fontSize: 10, fontWeight: '700', paddingHorizontal: 7, paddingVertical: 3, borderRadius: radii.pill, borderWidth: 1, borderColor: '#D6E4FF', backgroundColor: colors.primarySoft },
  actionSubtitle: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 3 },
  trendHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  trendIcon: { width: 29, height: 29, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.primarySoft },
  trendTitle: { color: colors.text, fontSize: 12, fontWeight: '700' },
  count: { color: colors.muted, fontSize: 9 },
  chart: { height: 86, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, paddingTop: 6, paddingHorizontal: 2 },
  chartColumn: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'flex-end', gap: 5 },
  chartBar: { width: '100%', maxWidth: 38, borderTopLeftRadius: 8, borderTopRightRadius: 8, backgroundColor: '#E2E8F0' },
  chartBarCurrent: { backgroundColor: colors.primary },
  chartLabel: { color: '#94A3B8', fontSize: 9 },
  chartLabelCurrent: { color: colors.primary, fontWeight: '700' },
  activityErrorRow: { alignItems: 'flex-start' },
  activityLoading: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  activityText: { color: colors.muted, fontSize: 11, lineHeight: 17, paddingVertical: 8 },
  privacy: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, marginTop: 1, borderRadius: radii.md, borderWidth: 1, borderColor: '#D6E4FF', backgroundColor: colors.primarySoft },
  privacyIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm, borderWidth: 1, borderColor: '#D6E4FF', backgroundColor: colors.surface },
  privacyText: { flex: 1, color: '#475569', fontSize: 10, lineHeight: 15 },
  field: { flex: 1, marginBottom: 10 },
  fieldLabel: { color: colors.muted, fontSize: 11, lineHeight: 16, fontWeight: '800', letterSpacing: 0.4, marginBottom: 7 },
  input: { minHeight: 54, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.md, color: colors.text, backgroundColor: colors.surface, fontSize: 15 },
  inputError: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  multiline: { minHeight: 64, paddingTop: 9, textAlignVertical: 'top' },
  formRow: { flexDirection: 'row', gap: 9, marginTop: 12 },
  formActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.sm },
  cancelButton: { minHeight: 48, paddingHorizontal: 15, justifyContent: 'center', borderRadius: radii.pill },
  cancelText: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  saveButton: { minHeight: 48, paddingHorizontal: 18, justifyContent: 'center', alignItems: 'center', borderRadius: radii.pill, backgroundColor: colors.primary },
  saveText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  disabled: { opacity: 0.6 },
  accountActions: { alignItems: 'center', marginTop: spacing.md, marginBottom: spacing.sm },
  signOutButton: { minHeight: 54, width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, backgroundColor: colors.surface, paddingHorizontal: spacing.lg, ...shadows.card },
  signOutText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  signOutError: { color: colors.danger, fontSize: 12, marginBottom: spacing.sm },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.48)', justifyContent: 'center', padding: 22 },
  confirmCard: { width: '100%', maxWidth: 420, alignSelf: 'center', backgroundColor: colors.surface, borderRadius: 26, padding: 22 },
  confirmIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 12, borderRadius: 16, backgroundColor: '#FEF2F2' },
  confirmTitle: { color: colors.text, fontSize: 22, lineHeight: 28, fontWeight: '800' },
  confirmCopy: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 8 },
  confirmActions: { gap: 9, marginTop: 20 },
  confirmButton: { minHeight: 52, width: '100%', justifyContent: 'center', alignItems: 'center', borderRadius: 26, backgroundColor: colors.danger },
  confirmButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  stayButton: { minHeight: 48, width: '100%', justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surface },
  stayButtonText: { color: colors.text, fontSize: 14, fontWeight: '700' },
});
