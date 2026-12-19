import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import { fetchTractorBrands, fetchTractorModels, updateProfile } from '../api/profile';
import type { ProfileDetails, TractorModelOption, UserProfile } from '../api/profile';
import { FALLBACK_TRACTOR_MODELS, OTHER_MODEL, TRACTOR_ATTACHMENT_OPTIONS, TRACTOR_BRAND_FALLBACKS } from './onboarding/constants';
import type { DriverMode, LabourService, OnboardingRole, SetupStep, TractorRateType } from './onboarding/types';

const RATE_OPTIONS: Array<{ key: TractorRateType; label: string }> = [
  { key: 'hour', label: 'Per hour' },
  { key: 'acre', label: 'Per acre' },
  { key: 'day', label: 'Per day' },
];

const REAL_TRACTOR_ATTACHMENT_OPTIONS = TRACTOR_ATTACHMENT_OPTIONS.filter((option) => option !== 'All');

type Props = {
  userId: string;
  profile: UserProfile;
  initialStep?: SetupStep;
  onProfileChange: (profile: UserProfile) => void;
  onBack: () => void;
};

export default function OnboardingScreen({ userId, profile, initialStep, onProfileChange, onBack }: Props) {
  const [role, setRole] = useState<OnboardingRole | null>(() => profile.roles[0] ?? null);
  const language = 'en';
  const showLanguageStep = false;
  const [step, setStep] = useState<SetupStep>(() =>
    initialStep ?? (profile.roles.includes('farmer') && !profile.onboardingComplete ? 'farmer' : 'role'));
  const [service, setService] = useState<LabourService | null>(() => profile.tractorServiceMode ? 'tractor' : initialStep === 'service' ? 'labour' : null);
  const [driverMode, setDriverMode] = useState<DriverMode>(() => profile.tractorServiceMode ?? 'tractor_driver');
  const [tractorBrand, setTractorBrand] = useState(profile.tractorBrand ?? '');
  const [tractorBrands, setTractorBrands] = useState<string[]>([]);
  const [brandPickerOpen, setBrandPickerOpen] = useState(false);
  const [tractorModel, setTractorModel] = useState(profile.tractorModel ?? '');
  const [customTractorBrand, setCustomTractorBrand] = useState('');
  const [customTractorModel, setCustomTractorModel] = useState('');
  const [tractorModels, setTractorModels] = useState<TractorModelOption[]>([]);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [horsepower, setHorsepower] = useState(profile.tractorHorsepower ?? '');
  const [attachments, setAttachments] = useState<string[]>(profile.tractorAttachments ?? []);
  const [otherAttachment, setOtherAttachment] = useState('');
  const [rateType, setRateType] = useState<TractorRateType>(profile.tractorRateType ?? 'day');
  const [rate, setRate] = useState(profile.tractorRate ? String(profile.tractorRate) : '');
  const [travelRadius, setTravelRadius] = useState(profile.tractorTravelRadius ? String(profile.tractorTravelRadius) : '10');
  const [licenceAdded, setLicenceAdded] = useState(profile.tractorLicenceStatus !== 'not_added');
  const [idAdded, setIdAdded] = useState(profile.tractorIdStatus !== 'not_added');
  const [verificationProfile, setVerificationProfile] = useState<UserProfile | null>(null);
  const [firstName, setFirstName] = useState(profile.firstName);
  const [lastName, setLastName] = useState(profile.lastName);
  const [address, setAddress] = useState(profile.homeAddress);
  const [mapLink, setMapLink] = useState(profile.homeAddressMapLink);
  const [homeCoordinates, setHomeCoordinates] = useState(() =>
    typeof profile.homeLatitude === 'number' && typeof profile.homeLongitude === 'number'
      ? { latitude: profile.homeLatitude, longitude: profile.homeLongitude }
      : null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (step !== 'tractor') return;
    let active = true;
    fetchTractorBrands().then((brands) => {
      if (active) setTractorBrands(brands.map((brand) => brand.name));
    }).catch(() => {
      if (active) setTractorBrands(TRACTOR_BRAND_FALLBACKS);
    });
    return () => { active = false; };
  }, [step]);

  useEffect(() => {
    if (step !== 'tractor' || !tractorBrand || tractorBrand === 'Other company') {
      setTractorModels(tractorBrand === 'Other company' ? [OTHER_MODEL] : []);
      return;
    }
    let active = true;
    setTractorModels([]);
    setTractorModel('');
    fetchTractorModels(tractorBrand).then((models) => {
      if (active) setTractorModels(models);
    }).catch(() => {
      if (active) setTractorModels([...(FALLBACK_TRACTOR_MODELS[tractorBrand] ?? []), OTHER_MODEL]);
    });
    return () => { active = false; };
  }, [step, tractorBrand]);

  async function save(selectedService: LabourService | null = service) {
    if (!role) {
      setError('Choose how you want to use Farmhands.');
      return;
    }
    if (role === 'farmer' && (!firstName.trim() || !address.trim() || !homeCoordinates)) {
      setError(homeCoordinates
        ? 'Enter your name and farm location to continue.'
        : 'Select your farm location from the suggestions to continue.');
      return;
    }
    const isTractorSetup = role === 'tractor' || (role === 'labour' && selectedService === 'tractor');
    if (role === 'labour' && !selectedService) {
      setError('Choose the work you want to offer.');
      return;
    }
    if (isTractorSetup && (!address.trim() || !homeCoordinates)) {
      setError('Search and select your work location to continue.');
      return;
    }
    if (isTractorSetup && (!tractorBrand.trim()
      || (tractorBrand === 'Other company' && !customTractorBrand.trim())
      || (tractorModel === 'Other model' && !customTractorModel.trim())
      || (attachments.includes('Other') && !otherAttachment.trim())
      || !rate.trim() || !licenceAdded || !idAdded)) {
      setError('Complete the tractor details and add both documents to continue.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const input: Partial<ProfileDetails> = {
        roles: [role === 'tractor' ? 'labour' : role],
        preferredLanguage: language,
        ...(role === 'farmer' ? {
          firstName: firstName.trim(),
        ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
          homeAddress: address.trim(),
          homeAddressMapLink: mapLink,
          homeLatitude: homeCoordinates?.latitude ?? null,
          homeLongitude: homeCoordinates?.longitude ?? null,
          onboardingComplete: true,
        } : {}),
        ...(isTractorSetup ? {
          onboardingComplete: true,
          homeAddress: address.trim(),
          homeAddressMapLink: mapLink,
          homeLatitude: homeCoordinates?.latitude ?? null,
          homeLongitude: homeCoordinates?.longitude ?? null,
          tractorServiceMode: driverMode,
          tractorBrand: tractorBrand === 'Other company' ? customTractorBrand.trim() : tractorBrand.trim(),
          tractorModel: tractorModel === 'Other model' ? customTractorModel.trim() : tractorModel.trim(),
          tractorHorsepower: horsepower,
          tractorAttachments: (() => {
            const selectedAttachments = attachments.filter((item) => item !== 'All');
            return selectedAttachments.includes('Other')
              ? [...selectedAttachments.filter((item) => item !== 'Other'), otherAttachment.trim()]
              : selectedAttachments;
          })(),
          tractorRateType: rateType,
          tractorRate: Number(rate),
          tractorTravelRadius: Number(travelRadius),
          tractorLicenceStatus: 'pending',
          tractorIdStatus: 'pending',
        } : {}),
      };
      const saved = await updateProfile(userId, input);
      if (isTractorSetup) {
        setVerificationProfile(saved);
        setStep('verification');
      } else {
        onProfileChange(saved);
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your profile. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function continueSetup() {
    if (step === 'role') {
      if (!role) {
        setError('Choose how you want to use Farmhands.');
        return;
      }
      setError('');
      if (showLanguageStep) setStep('language');
      else if (role === 'farmer') setStep('farmer');
      else if (role === 'tractor') { setService('tractor'); setStep('driverMode'); }
      else void save('labour');
      return;
    }
    if (step === 'language' && role === 'farmer') {
      setError('');
      setStep('farmer');
      return;
    }
    if (step === 'language' && role === 'tractor') {
      setError('');
      setService('tractor');
      setStep('driverMode');
      return;
    }
    if (step === 'language' && role === 'labour') {
      setError('');
      void save('labour');
      return;
    }
    if (step === 'service') {
      if (!service) {
        setError('Choose the work you want to offer.');
        return;
      }
      setError('');
      if (service === 'tractor') setStep('driverMode');
      else void save();
      return;
    }
    if (step === 'driverMode') {
      setStep(driverMode === 'tractor_driver' ? 'tractor' : 'rates');
      return;
    }
    if (step === 'tractor') {
      setStep('rates');
      return;
    }
    if (step === 'rates') {
      setStep('documents');
      return;
    }
    if (step === 'verification') {
      if (verificationProfile) onProfileChange(verificationProfile);
      return;
    }
    void save();
  }

  function goBack() {
    if (step === 'language') setStep('role');
    else if (step === 'service') setStep(showLanguageStep ? 'language' : 'role');
    else if (step === 'driverMode') setStep(role === 'tractor' ? (showLanguageStep ? 'language' : 'role') : 'service');
    else if (step === 'tractor') setStep('driverMode');
    else if (step === 'rates') setStep(driverMode === 'tractor_driver' ? 'tractor' : 'driverMode');
    else if (step === 'documents') setStep('rates');
    else if (step === 'verification') setStep('documents');
    else if (step === 'farmer') setStep(showLanguageStep ? 'language' : 'role');
  }

  const toggleAttachment = (value: string) => setAttachments((current) => {
    const selected = current.filter((item) => item !== 'All');
    if (value === 'All') {
      return selected.length === REAL_TRACTOR_ATTACHMENT_OPTIONS.length ? [] : [...REAL_TRACTOR_ATTACHMENT_OPTIONS];
    }
    return selected.includes(value) ? selected.filter((item) => item !== value) : [...selected, value];
  });

  return <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
    <View style={styles.topBar}>
      <Pressable
        style={styles.stepBackButton}
        onPress={step === 'role' ? onBack : goBack}
        accessibilityRole="button"
        accessibilityLabel={step === 'role' ? 'Back to sign in' : 'Go back'}
      >
        <Ionicons name="chevron-back" size={22} color="#2563EB" />
      </Pressable>
      <View style={styles.titleBlock}>
        <Text style={styles.title}>{step === 'role'
          ? <>How will you <Text style={styles.titleAccent}>use Farmhands?</Text></>
          : step === 'language'
            ? <>Choose your <Text style={styles.titleAccent}>language</Text></>
            : step === 'service'
              ? <>What work do you <Text style={styles.titleAccent}>offer?</Text></>
              : step === 'driverMode'
                ? <>How do you <Text style={styles.titleAccent}>work?</Text></>
                : step === 'tractor'
                  ? <>Your <Text style={styles.titleAccent}>tractor</Text></>
                  : step === 'rates'
                    ? <>Rates and <Text style={styles.titleAccent}>area</Text></>
                    : step === 'documents'
                      ? <>Show us you can <Text style={styles.titleAccent}>drive</Text></>
                      : step === 'verification'
                        ? <>We are checking your <Text style={styles.titleAccent}>licence</Text></>
                        : <>Tell us about <Text style={styles.titleAccent}>your farm</Text></>}</Text>
        <Text style={styles.subtitle}>{step === 'role'
          ? 'మీరు తర్వాత మీ ప్రొఫైల్‌లో మార్చుకోవచ్చు.'
          : step === 'language'
            ? 'మీకు నచ్చిన భాషను ఎంచుకోండి.'
          : step === 'service'
            ? 'Choose one service to start. You can add more later.'
            : step === 'driverMode'
              ? 'Tell farmers what you can bring to the job.'
              : step === 'tractor'
                ? 'Farmers will see these details on your service card.'
                : step === 'rates'
                  ? 'Set a clear price and how far you can travel.'
                  : step === 'documents'
                    ? 'A verified badge helps farmers choose with confidence.'
                    : step === 'verification'
                      ? 'Usually completed within 1–2 days. We will message you when you are approved.'
                    : 'మీ వ్యవసాయ పనికి దగ్గరలో ఉన్న కూలీలను కనుగొనండి.'}</Text>
      </View>
    </View>

    {step === 'role' ? <>
      <Pressable style={[styles.roleCard, role === 'farmer' && styles.selectedCard]} onPress={() => setRole('farmer')} accessibilityRole="radio" accessibilityState={{ selected: role === 'farmer' }}>
        <View style={styles.roleIcon}><Ionicons name="people-outline" size={24} color="#0F172A" /></View>
        <View style={styles.roleCopy}><Text style={styles.roleTitle}>I need workers</Text><Text style={styles.roleDescription}>నా వ్యవసాయ పనికి కూలీలు కావాలి</Text></View>
        <View style={[styles.roleCheck, role === 'farmer' && styles.roleCheckSelected]}>{role === 'farmer' && <Ionicons name="checkmark" size={20} color="#FFFFFF" />}</View>
      </Pressable>
      <Pressable style={[styles.roleCard, role === 'labour' && styles.selectedCard]} onPress={() => setRole('labour')} accessibilityRole="radio" accessibilityState={{ selected: role === 'labour' }}>
        <View style={styles.roleIcon}><Ionicons name="hand-left-outline" size={24} color="#0F172A" /></View>
        <View style={styles.roleCopy}><Text style={styles.roleTitle}>I want work</Text><Text style={styles.roleDescription}>నాకు వ్యవసాయ పని కావాలి</Text></View>
        <View style={[styles.roleCheck, role === 'labour' && styles.roleCheckSelected]}>{role === 'labour' && <Ionicons name="checkmark" size={20} color="#FFFFFF" />}</View>
      </Pressable>
      <Pressable style={[styles.roleCard, role === 'tractor' && styles.selectedCard]} onPress={() => setRole('tractor')} accessibilityRole="radio" accessibilityState={{ selected: role === 'tractor' }}>
        <View style={styles.roleIcon}><ServiceIcon icon="tractor-variant" color="#0F172A" /></View>
        <View style={styles.roleCopy}><Text style={styles.roleTitle}>Tractor work</Text><Text style={styles.roleDescription}>నేను ట్రాక్టర్ పని చేస్తాను</Text></View>
        <View style={[styles.roleCheck, role === 'tractor' && styles.roleCheckSelected]}>{role === 'tractor' && <Ionicons name="checkmark" size={20} color="#FFFFFF" />}</View>
      </Pressable>
    </> : step === 'language' ? <>
      <Text style={styles.fieldLabel}>APP LANGUAGE</Text>
      <View style={styles.languageRow}>
        <View style={[styles.languageChoice, styles.languageSelected]} accessibilityRole="radio" accessibilityState={{ selected: true }}>
          <View style={styles.languageCopy}>
            <Text style={styles.languageText}>English</Text>
            <Text style={styles.languageTranslation}>App language</Text>
          </View>
          <View style={[styles.languageRadio, styles.languageRadioSelected]}><View style={styles.languageRadioDot} /></View>
        </View>
        <View style={[styles.languageChoice, styles.languageDisabled]} accessibilityRole="radio" accessibilityState={{ disabled: true }}>
          <View style={styles.languageCopy}>
            <Text style={styles.languageText}>తెలుగు</Text>
            <Text style={styles.languageTranslation}>Coming soon</Text>
          </View>
          <View style={styles.languageRadio} />
        </View>
      </View>
    </> : step === 'service' ? <>
      <Text style={styles.fieldLabel}>CHOOSE YOUR SERVICE</Text>
      <SetupChoice selected={service === 'labour'} icon="account-group-outline" title="Farm labour" description="Sowing, weeding, fertilizer, and harvesting." onPress={() => setService('labour')} />
      <SetupChoice selected={service === 'tractor'} icon="tractor-variant" title="Tractor driver" description="Bring your tractor or drive the farmer’s tractor." onPress={() => setService('tractor')} />
    </> : step === 'driverMode' ? <>
      <Text style={styles.fieldLabel}>HOW DO YOU WORK?</Text>
      <SetupChoice selected={driverMode === 'tractor_driver'} icon="tractor-variant" title="Tractor + driver" description="I bring my tractor and drive it." onPress={() => setDriverMode('tractor_driver')} />
      <SetupChoice selected={driverMode === 'driver_only'} icon="account-outline" title="Driver for farmer’s tractor" description="Farmers provide the tractor. I provide the driving." onPress={() => setDriverMode('driver_only')} />
    </> : step === 'tractor' ? <>
      <Text style={styles.fieldLabel}>TRACTOR COMPANY</Text>
      <Pressable style={styles.modelPicker} onPress={() => setBrandPickerOpen((open) => !open)} accessibilityRole="button" accessibilityLabel="Choose tractor company"><Text style={[styles.modelPickerText, !tractorBrand && styles.placeholderText]}>{tractorBrand || 'Choose tractor company'}</Text><Ionicons name={brandPickerOpen ? 'chevron-up' : 'chevron-down'} size={20} color="#2563EB" /></Pressable>
      {brandPickerOpen && <View style={styles.modelOptions}>{tractorBrands.map((brand) => <Pressable key={brand} style={[styles.modelOption, tractorBrand === brand && styles.modelOptionSelected]} onPress={() => { setTractorBrand(brand); setBrandPickerOpen(false); }}><Text style={[styles.modelOptionText, tractorBrand === brand && styles.modelOptionTextSelected]}>{brand}</Text>{tractorBrand === brand && <Ionicons name="checkmark-circle" size={19} color="#047857" />}</Pressable>)}</View>}
      {tractorBrand === 'Other company' && <AppTextInput style={styles.input} value={customTractorBrand} onChangeText={setCustomTractorBrand} placeholder="Enter tractor company" />}
      <Text style={styles.fieldLabel}>TRACTOR MODEL <Text style={styles.optionalLabel}>(optional)</Text></Text>
      <Pressable style={[styles.modelPicker, !tractorBrand && styles.modelPickerDisabled]} onPress={() => { if (tractorBrand) setModelPickerOpen((open) => !open); }} accessibilityRole="button" accessibilityLabel="Choose tractor model"><Text style={[styles.modelPickerText, !tractorModel && styles.placeholderText]}>{tractorModel || (tractorBrand ? 'Choose your tractor model' : 'Choose company first')}</Text><Ionicons name={modelPickerOpen ? 'chevron-up' : 'chevron-down'} size={20} color={tractorBrand ? '#2563EB' : '#94A3B8'} /></Pressable>
      {modelPickerOpen && <View style={styles.modelOptions}>{tractorModels.map((model) => <Pressable key={model.name} style={[styles.modelOption, tractorModel === model.name && styles.modelOptionSelected]} onPress={() => { setTractorModel(model.name); setHorsepower(model.horsepower); setModelPickerOpen(false); }}><View style={styles.modelOptionCopy}><Text style={[styles.modelOptionText, tractorModel === model.name && styles.modelOptionTextSelected]}>{model.name}</Text>{model.horsepower ? <Text style={styles.modelHorsepower}>{model.horsepower}</Text> : null}</View>{tractorModel === model.name && <Ionicons name="checkmark-circle" size={19} color="#047857" />}</Pressable>)}</View>}
      {tractorModel === 'Other model' && <AppTextInput style={styles.input} value={customTractorModel} onChangeText={setCustomTractorModel} placeholder="Enter tractor model name" />}
      <Text style={styles.helperText}>Horsepower is shown automatically from the selected model.</Text>
      <Text style={styles.fieldLabel}>ATTACHMENTS YOU HAVE</Text>
      <View style={styles.chipRow}>
        {TRACTOR_ATTACHMENT_OPTIONS.map((attachment) => (
          <OptionChip
            key={attachment}
            label={attachment}
            selected={attachment === 'All'
              ? REAL_TRACTOR_ATTACHMENT_OPTIONS.every((option) => attachments.includes(option))
              : attachments.includes(attachment)}
            onPress={() => toggleAttachment(attachment)}
          />
        ))}
      </View>
      {attachments.includes('Other') && <AppTextInput style={styles.input} value={otherAttachment} onChangeText={setOtherAttachment} placeholder="Enter attachment name" />}
    </> : step === 'rates' ? <>
      <Text style={styles.fieldLabel}>HOW DO YOU CHARGE?</Text>
      <View style={styles.rateTabs} accessibilityRole="tablist">{RATE_OPTIONS.map((item) => <Pressable key={item.key} style={[styles.rateTab, rateType === item.key && styles.rateTabSelected]} onPress={() => setRateType(item.key)} accessibilityRole="tab" accessibilityState={{ selected: rateType === item.key }}><Text style={[styles.rateTabText, rateType === item.key && styles.rateTabTextSelected]}>{item.label}</Text></Pressable>)}</View>
      <Text style={styles.fieldLabel}>YOUR RATE (₹ / {rateType})</Text>
      <AppTextInput style={styles.input} value={rate} onChangeText={setRate} placeholder="Example: 700" keyboardType="number-pad" />
      <Text style={styles.fieldLabel}>HOW FAR CAN YOU TRAVEL?</Text>
      <View style={styles.chipRow}>{['10', '15', '25'].map((value) => <OptionChip key={value} label={`${value} km`} selected={travelRadius === value} onPress={() => setTravelRadius(value)} />)}</View>
      <PlaceAutocompleteField
        label="WORK LOCATION"
        value={address}
        onChangeText={(value) => { setAddress(value); setMapLink(null); setHomeCoordinates(null); }}
        onSelect={(place) => {
          setAddress(place.address);
          setMapLink(place.mapLink);
          setHomeCoordinates({ latitude: place.latitude, longitude: place.longitude });
        }}
        hint={homeCoordinates ? 'Location selected.' : 'Search and select where you start work.'}
      />
      <View style={styles.infoBox}><Ionicons name="information-circle-outline" size={18} color="#2563EB" /><Text style={styles.infoText}>Farmers see your rate and travel distance before sending a request.</Text></View>
    </> : step === 'documents' ? <>
      <DocumentRow title="Driving licence" subtitle="Add a clear photo of the front and back." added={licenceAdded} onPress={() => setLicenceAdded((value) => !value)} />
      <DocumentRow title="ID proof" subtitle="Aadhaar or voter ID. Your number stays hidden." added={idAdded} onPress={() => setIdAdded((value) => !value)} />
      <View style={styles.infoBox}><Ionicons name="lock-closed-outline" size={18} color="#047857" /><Text style={styles.infoText}>Documents are private. Farmers see only your verified badge.</Text></View>
    </> : step === 'verification' ? <>
      <View style={styles.verificationIcon}><Ionicons name="time-outline" size={30} color="#2563EB" /></View>
      <View style={styles.verificationCard}><Text style={styles.verificationTitle}>Documents submitted</Text><Text style={styles.verificationMeta}>We are checking your licence and ID.</Text><View style={styles.statusLine}><Ionicons name="checkmark-circle" size={20} color="#047857" /><Text style={styles.statusText}>Documents submitted</Text></View><View style={styles.statusLine}><Ionicons name="time-outline" size={20} color="#2563EB" /><Text style={styles.statusText}>Checking your licence</Text></View><View style={styles.statusLine}><Ionicons name="ellipse-outline" size={20} color="#CBD5E1" /><Text style={styles.statusTextMuted}>Approved · Farmers can find you</Text></View></View>
      <View style={styles.waitingCard}><Text style={styles.waitingTitle}>While you wait</Text><Text style={styles.waitingText}>You can update your free days from the driver home screen.</Text></View>
    </> : <>
      <Text style={styles.fieldLabel}>YOUR NAME</Text>
      <AppTextInput style={styles.input} value={firstName} onChangeText={setFirstName} placeholder="First name" autoComplete="given-name" />
      <AppTextInput style={styles.input} value={lastName} onChangeText={setLastName} placeholder="Last name" autoComplete="family-name" />
      <PlaceAutocompleteField
        label="FARM LOCATION"
        value={address}
        onChangeText={(value) => { setAddress(value); setMapLink(null); setHomeCoordinates(null); }}
        onSelect={(place) => {
          setAddress(place.address);
          setMapLink(place.mapLink);
          setHomeCoordinates({ latitude: place.latitude, longitude: place.longitude });
        }}
        hint={homeCoordinates ? 'Location selected.' : 'Search and select your location.'}
      />
    </>}

    {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
    <View style={styles.actions}>
      <Pressable style={[styles.continueButton, loading && styles.disabled]} onPress={() => {
        continueSetup();
      }} disabled={loading}>
        {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.continueText}>{step === 'farmer' ? 'Finish setup' : step === 'documents' ? 'Submit for checking' : step === 'verification' ? 'Go to home' : 'Continue'}</Text>}
      </Pressable>
    </View>
  </ScrollView>;
}

function SetupChoice({ selected, icon, title, description, onPress }: { selected: boolean; icon: keyof typeof MaterialCommunityIcons.glyphMap; title: string; description: string; onPress: () => void }) {
  return <Pressable style={[styles.setupChoice, selected && styles.setupChoiceSelected]} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }}>
    <View style={styles.setupChoiceIcon}><ServiceIcon icon={icon} color="#2563EB" /></View>
    <View style={styles.setupChoiceCopy}><Text style={styles.setupChoiceTitle}>{title}</Text><Text style={styles.setupChoiceDescription}>{description}</Text></View>
    <View style={[styles.setupChoiceCheck, selected && styles.setupChoiceCheckSelected]}>{selected && <Ionicons name="checkmark" size={17} color="#FFFFFF" />}</View>
  </Pressable>;
}

function ServiceIcon({ icon, color }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; color: string }) {
  if (icon === 'tractor-variant') {
    return <View style={styles.tractorTrolleyIcon}><MaterialCommunityIcons name="truck-trailer" size={15} color={color} /><MaterialCommunityIcons name="tractor-variant" size={25} color={color} /></View>;
  }
  return <MaterialCommunityIcons name={icon} size={24} color={color} />;
}

function OptionChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable style={[styles.optionChip, selected && styles.optionChipSelected]} onPress={onPress}><Text style={[styles.optionChipText, selected && styles.optionChipTextSelected]}>{label}</Text></Pressable>;
}

function DocumentRow({ title, subtitle, added, onPress }: { title: string; subtitle: string; added: boolean; onPress: () => void }) {
  return <Pressable style={styles.documentRow} onPress={onPress}><View style={styles.documentIcon}><Ionicons name="document-text-outline" size={21} color="#2563EB" /></View><View style={styles.documentCopy}><Text style={styles.documentTitle}>{title}</Text><Text style={styles.documentSubtitle}>{subtitle}</Text></View><View style={[styles.addButton, added && styles.addButtonAdded]}><Text style={[styles.addButtonText, added && styles.addButtonTextAdded]}>{added ? 'Added' : 'Add'}</Text></View></Pressable>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', maxWidth: 760, alignSelf: 'center', padding: 24, paddingTop: 38, paddingBottom: 26, backgroundColor: 'transparent' },
  topBar: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 18 },
  titleBlock: { flex: 1 },
  stepBackButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DBEAFE' },
  title: { color: '#0F172A', fontSize: 32, lineHeight: 39, fontWeight: '800', letterSpacing: -0.7 },
  titleAccent: { color: '#3477F6' },
  subtitle: { color: '#64748B', fontSize: 16, lineHeight: 23, marginTop: 8 },
  roleCard: { minHeight: 96, borderRadius: 24, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', padding: 16, marginBottom: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  selectedCard: { borderColor: '#2563EB', borderWidth: 2 },
  setupChoice: { minHeight: 88, borderRadius: 22, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', padding: 14, marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  setupChoiceSelected: { borderColor: '#2563EB', borderWidth: 2, backgroundColor: '#EFF6FF' },
  setupChoiceIcon: { width: 46, height: 46, borderRadius: 15, backgroundColor: '#DBEAFE', alignItems: 'center', justifyContent: 'center' },
  tractorTrolleyIcon: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  setupChoiceCopy: { flex: 1 },
  setupChoiceTitle: { color: '#0F172A', fontSize: 17, fontWeight: '700' },
  setupChoiceDescription: { color: '#64748B', fontSize: 13, lineHeight: 18, marginTop: 3 },
  setupChoiceCheck: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' },
  setupChoiceCheckSelected: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  roleIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  roleCheck: { width: 27, height: 27, borderRadius: 8, borderWidth: 1.5, borderColor: '#CBD5E1', alignItems: 'center', justifyContent: 'center' },
  roleCheckSelected: { backgroundColor: '#2563EB', borderColor: '#2563EB' },
  roleCopy: { flex: 1 },
  roleTitle: { color: '#0F172A', fontSize: 18, fontWeight: '700' },
  roleDescription: { color: '#64748B', fontSize: 14, marginTop: 4 },
  fieldLabel: { color: '#64748B', fontWeight: '700', fontSize: 14, letterSpacing: 0.8, marginTop: 22, marginBottom: 12 },
  optionalLabel: { color: '#94A3B8', fontWeight: '500', letterSpacing: 0 },
  languageRow: { flexDirection: 'column', gap: 14 },
  languageChoice: { minHeight: 82, paddingHorizontal: 20, borderRadius: 24, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  languageCopy: { alignItems: 'flex-start', gap: 3 },
  languageSelected: { borderColor: '#2563EB', borderWidth: 2 },
  languageDisabled: { opacity: 0.55 },
  languageRadio: { width: 28, height: 28, borderWidth: 2, borderColor: '#CBD5E1', borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  languageRadioSelected: { borderColor: '#2563EB' },
  languageRadioDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: '#2563EB' },
  languageText: { color: '#0F172A', fontWeight: '600', fontSize: 17 },
  languageTranslation: { color: '#64748B', fontWeight: '500', fontSize: 14 },
  input: { minHeight: 54, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 22, backgroundColor: '#FFFFFF', paddingHorizontal: 16, paddingVertical: 13, color: '#0F172A', fontSize: 16, marginBottom: 10 },
  modelPicker: { minHeight: 54, borderWidth: 1, borderColor: '#D7E3F4', borderRadius: 18, backgroundColor: '#FFFFFF', paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  modelPickerDisabled: { backgroundColor: '#F8FAFC', borderColor: '#E2E8F0' },
  modelPickerText: { color: '#0F172A', fontSize: 15, flex: 1 },
  placeholderText: { color: '#94A3B8' },
  modelOptions: { borderWidth: 1, borderColor: '#D7E3F4', borderRadius: 16, backgroundColor: '#FFFFFF', overflow: 'hidden', marginBottom: 14 },
  modelOption: { minHeight: 48, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#EFF6FF' },
  modelOptionSelected: { backgroundColor: '#EFF6FF' },
  modelOptionCopy: { flex: 1 },
  modelOptionText: { color: '#334155', fontSize: 13, fontWeight: '600' },
  modelOptionTextSelected: { color: '#2563EB', fontWeight: '800' },
  modelHorsepower: { color: '#64748B', fontSize: 11, marginTop: 3 },
  helperText: { color: '#64748B', fontSize: 12, lineHeight: 17, marginTop: -2, marginBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginBottom: 8 },
  rateTabs: { flexDirection: 'row', backgroundColor: '#E8F1FF', borderRadius: 15, padding: 4, gap: 4, marginBottom: 16 },
  rateTab: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  rateTabSelected: { backgroundColor: '#2563EB', shadowColor: '#2563EB', shadowOpacity: 0.18, shadowRadius: 5, shadowOffset: { width: 0, height: 2 }, elevation: 2 },
  rateTabText: { color: '#475569', fontSize: 12, fontWeight: '700' },
  rateTabTextSelected: { color: '#FFFFFF' },
  optionChip: { borderRadius: 18, borderWidth: 1, borderColor: '#D7E3F4', backgroundColor: '#FFFFFF', paddingHorizontal: 13, paddingVertical: 10 },
  optionChipSelected: { borderColor: '#2563EB', backgroundColor: '#2563EB' },
  optionChipText: { color: '#334155', fontSize: 12, fontWeight: '700' },
  optionChipTextSelected: { color: '#FFFFFF' },
  infoBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#E0F2FE', borderRadius: 14, padding: 13, marginTop: 8 },
  infoText: { flex: 1, color: '#475569', fontSize: 12, lineHeight: 17 },
  documentRow: { minHeight: 78, borderRadius: 18, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', padding: 12, flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 12 },
  documentIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  documentCopy: { flex: 1 },
  documentTitle: { color: '#0F172A', fontSize: 15, fontWeight: '700' },
  documentSubtitle: { color: '#64748B', fontSize: 11, lineHeight: 16, marginTop: 3 },
  addButton: { borderRadius: 13, backgroundColor: '#DBEAFE', paddingHorizontal: 12, paddingVertical: 9 },
  addButtonAdded: { backgroundColor: '#DCFCE7' },
  addButtonText: { color: '#2563EB', fontSize: 12, fontWeight: '800' },
  addButtonTextAdded: { color: '#047857' },
  verificationIcon: { width: 76, height: 76, borderRadius: 38, backgroundColor: '#DBEAFE', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 18 },
  verificationCard: { backgroundColor: '#FFFFFF', borderRadius: 20, borderWidth: 1, borderColor: '#DBEAFE', padding: 18, marginBottom: 14 },
  verificationTitle: { color: '#0F172A', fontSize: 17, fontWeight: '800' },
  verificationMeta: { color: '#64748B', fontSize: 12, marginTop: 5, marginBottom: 14 },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 8 },
  statusText: { color: '#334155', fontSize: 13, fontWeight: '700' },
  statusTextMuted: { color: '#94A3B8', fontSize: 13 },
  waitingCard: { backgroundColor: '#F8FAFC', borderRadius: 16, padding: 16, marginBottom: 18 },
  waitingTitle: { color: '#0F172A', fontSize: 14, fontWeight: '800' },
  waitingText: { color: '#64748B', fontSize: 12, lineHeight: 17, marginTop: 5 },
  hint: { color: '#64748B', fontSize: 13, lineHeight: 18, marginTop: 8 },
  error: { color: '#A0443D', fontSize: 13, marginTop: 14 },
  actions: { flexDirection: 'row', marginTop: 'auto', paddingTop: 30 },
  backButton: { minHeight: 56, borderRadius: 28, paddingHorizontal: 20, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF' },
  backText: { color: '#0F172A', fontWeight: '700' },
  continueButton: { flex: 1, minHeight: 58, borderRadius: 30, justifyContent: 'center', alignItems: 'center', backgroundColor: '#2563EB' },
  continueText: { color: '#FFFFFF', fontWeight: '700', fontSize: 18 },
  disabled: { opacity: 0.65 },
});
