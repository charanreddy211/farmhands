import { useEffect, useState } from 'react';
import { ActivityIndicator, BackHandler, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import { fetchTractorBrands, fetchTractorModels, updateProfile } from '../api/profile';
import type { ProfileDetails, TractorModelOption, UserProfile } from '../api/profile';
import { FALLBACK_TRACTOR_MODELS, OTHER_MODEL, TRACTOR_ATTACHMENT_OPTIONS, TRACTOR_BRAND_FALLBACKS } from './onboarding/constants';
import type { DriverMode, LabourService, OnboardingRole, SetupStep, TractorRateType } from './onboarding/types';
import { appHeaderButton, colors, radii, shadows, spacing } from '../theme';
import { ChoiceCard, MotionPressable } from './ui';

const Pressable = MotionPressable;

const RATE_OPTIONS: Array<{ key: TractorRateType; label: string }> = [
  { key: 'hour', label: 'Per hour' },
  { key: 'acre', label: 'Per acre' },
  { key: 'day', label: 'Per day' },
];

const REAL_TRACTOR_ATTACHMENT_OPTIONS = TRACTOR_ATTACHMENT_OPTIONS.filter((option) => option !== 'All' && option !== 'Other');

type Props = {
  userId: string;
  profile: UserProfile;
  initialStep?: SetupStep;
  onProfileChange: (profile: UserProfile) => void;
  onBack: () => void;
  onStartSprayer: (profile: UserProfile) => void;
  backLabel?: string;
};

export default function OnboardingScreen({ userId, profile, initialStep, onProfileChange, onBack, onStartSprayer, backLabel = 'Back' }: Props) {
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
  const [rateType, setRateType] = useState<TractorRateType>(profile.tractorRateType ?? 'hour');
  const [rate, setRate] = useState(profile.tractorRate ? String(profile.tractorRate) : '');
  const [travelRadius, setTravelRadius] = useState(profile.tractorTravelRadius ? String(profile.tractorTravelRadius) : '10');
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
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);

  function clearFieldError(field: string) {
    if (fieldError?.field === field) setFieldError(null);
  }

  function showFieldError(field: string, message: string) {
    setError('');
    setFieldError({ field, message });
  }

  function validateTractorDetails(): boolean {
    if (!tractorBrand.trim()) {
      showFieldError('tractorBrand', 'Choose your tractor company.');
      return false;
    }
    if (tractorBrand === 'Other company' && !customTractorBrand.trim()) {
      showFieldError('customTractorBrand', 'Enter your tractor company.');
      return false;
    }
    if (tractorModel === 'Other model' && !customTractorModel.trim()) {
      showFieldError('customTractorModel', 'Enter your tractor model.');
      return false;
    }
    if (attachments.includes('Other') && !otherAttachment.trim()) {
      showFieldError('otherAttachment', 'Enter the attachment name.');
      return false;
    }
    return true;
  }

  function validateWorkLocation(): boolean {
    if (!address.trim() || !homeCoordinates) {
      showFieldError('address', 'Select your work location from the suggestions.');
      return false;
    }
    return true;
  }

  function validateRateDetails(): boolean {
    const rateAmount = Number(rate);
    if (!rate.trim() || !Number.isFinite(rateAmount) || rateAmount <= 0) {
      showFieldError('rate', 'Enter a rate greater than ₹0.');
      return false;
    }
    const radius = Number(travelRadius);
    if (!Number.isFinite(radius) || radius <= 0) {
      showFieldError('travelRadius', 'Choose how far you can travel.');
      return false;
    }
    return true;
  }

  function validateDriverName(): boolean {
    if (!firstName.trim()) {
      showFieldError('firstName', 'Enter your name so farmers know who will arrive.');
      return false;
    }
    return true;
  }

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
      showFieldError('role', 'Choose how you want to use Farmhands.');
      return;
    }
    if ((role === 'farmer' || role === 'sprayer') && (!firstName.trim() || !address.trim() || !homeCoordinates)) {
      showFieldError(!firstName.trim() ? 'firstName' : 'address', !firstName.trim()
        ? 'Enter your first name.'
          : 'Select your home location from the suggestions.');
      return;
    }
    const isTractorSetup = role === 'tractor' || (role === 'labour' && selectedService === 'tractor');
    if (role === 'labour' && !selectedService) {
      showFieldError('service', 'Choose the work you want to offer.');
      return;
    }
    if (isTractorSetup && (!validateDriverName() || !validateTractorDetails() || !validateWorkLocation() || !validateRateDetails())) return;
    setLoading(true);
    setError('');
    try {
    const selectedAccountRole = role === 'tractor' ? 'labour' : role;
      // Returning users may add the other Farmhands experience. Never replace
      // their existing role when they are completing this role-selection flow.
      const roles = Array.from(new Set([
        ...profile.roles,
        selectedAccountRole,
      ]));
      const input: Partial<ProfileDetails> = {
        roles,
        preferredLanguage: language,
        ...(role === 'farmer' || role === 'sprayer' ? {
          firstName: firstName.trim(),
        ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
          homeAddress: address.trim(),
          homeAddressMapLink: mapLink,
          homeLatitude: homeCoordinates?.latitude ?? null,
          homeLongitude: homeCoordinates?.longitude ?? null,
          onboardingComplete: true,
        } : {}),
        ...(isTractorSetup ? {
          firstName: firstName.trim(),
          ...(lastName.trim() ? { lastName: lastName.trim() } : {}),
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
        } : {}),
      };
      const saved = await updateProfile(userId, input);
      if (role === 'sprayer') onStartSprayer(saved);
      else onProfileChange(saved);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your profile. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function continueSetup() {
    if (step === 'role') {
      if (!role) {
        showFieldError('role', 'Choose how you want to use Farmhands.');
        return;
      }
      setError('');
      if (showLanguageStep) setStep('language');
      else if (role === 'farmer') setStep('farmer');
      else if (role === 'tractor') { setService('tractor'); setStep('driverMode'); }
      else if (role === 'sprayer') {
        if (firstName.trim() && address.trim() && homeCoordinates) void save();
        else setStep('farmer');
      }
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
        showFieldError('service', 'Choose the work you want to offer.');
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
      if (!validateTractorDetails()) return;
      setStep('rates');
      return;
    }
    if (step === 'rates') {
      if (!validateDriverName()) return;
      void save();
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
    else if (step === 'farmer') setStep(showLanguageStep ? 'language' : 'role');
  }

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!loading) {
        if (step === 'role') onBack();
        else goBack();
      }
      return true;
    });
    return () => subscription.remove();
  });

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
        disabled={loading}
        accessibilityRole="button"
        accessibilityLabel={step === 'role' ? backLabel : 'Go back'}
      >
        <Ionicons name="chevron-back" size={22} color="#2563EB" />
      </Pressable>
      <View style={styles.titleBlock}>
        <Text style={styles.title} accessibilityRole="header">{step === 'role'
          ? <>Choose your <Text style={styles.titleAccent}>role</Text></>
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
                      : <>Tell us about <Text style={styles.titleAccent}>yourself</Text></>}</Text>
        <Text style={styles.subtitle}>{step === 'role'
          ? 'You can change this later in your profile.'
          : step === 'language'
            ? 'Choose the language you want to use.'
          : step === 'service'
            ? 'Choose one service to start. You can add more later.'
            : step === 'driverMode'
              ? 'Tell farmers what you can bring to the job.'
              : step === 'tractor'
                ? 'Farmers will see these details on your service card.'
                  : step === 'rates'
                    ? 'Set a clear price and how far you can travel.'
                    : 'Add your home location. Choose the farm location when booking work.'}</Text>
      </View>
    </View>

    {step === 'role' ? <View style={styles.choiceList}>
      <ChoiceCard testID="onboarding-role-farmer" title="I need workers" description="Find workers for your farm" icon={<Ionicons name="people-outline" size={24} color={colors.primary} />} selected={role === 'farmer'} onPress={() => { clearFieldError('role'); setRole('farmer'); }} />
      <ChoiceCard testID="onboarding-role-labour" title="I want work" description="Find farm work nearby" icon={<Ionicons name="hand-left-outline" size={24} color={colors.primary} />} selected={role === 'labour'} onPress={() => { clearFieldError('role'); setRole('labour'); }} />
      <ChoiceCard testID="onboarding-role-tractor" title="Tractor work" description="Offer tractor or driver services" icon={<ServiceIcon icon="tractor-variant" color={colors.primary} />} selected={role === 'tractor'} onPress={() => { clearFieldError('role'); setRole('tractor'); }} />
      <ChoiceCard testID="onboarding-role-sprayer" title="Spraying work" description="Offer drone or pump spraying" icon={<ServiceIcon icon="quadcopter" color={colors.primary} />} selected={role === 'sprayer'} onPress={() => { clearFieldError('role'); setRole('sprayer'); }} />
      <FieldError message={fieldError?.field === 'role' ? fieldError.message : undefined} />
      </View> : step === 'language' ? <>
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
      <SetupChoice selected={service === 'labour'} icon="account-group-outline" title="Farm Worker" description="Sowing, weeding, fertilizer, and harvesting." onPress={() => { clearFieldError('service'); setService('labour'); }} />
      <SetupChoice selected={service === 'tractor'} icon="tractor-variant" title="Tractor driver" description="Bring your tractor or drive the farmer’s tractor." onPress={() => { clearFieldError('service'); setService('tractor'); }} />
      <FieldError message={fieldError?.field === 'service' ? fieldError.message : undefined} />
    </> : step === 'driverMode' ? <>
      <Text style={styles.fieldLabel}>HOW DO YOU WORK?</Text>
      <SetupChoice selected={driverMode === 'tractor_driver'} icon="tractor-variant" title="Tractor + driver" description="I bring my tractor and drive it." onPress={() => { clearFieldError('driverMode'); setDriverMode('tractor_driver'); }} />
      <SetupChoice selected={driverMode === 'driver_only'} icon="account-outline" title="Driver for farmer’s tractor" description="Farmers provide the tractor. I provide the driving." onPress={() => { clearFieldError('driverMode'); setDriverMode('driver_only'); }} />
      <FieldError message={fieldError?.field === 'driverMode' ? fieldError.message : undefined} />
    </> : step === 'tractor' ? <>
      <Text style={styles.fieldLabel}>TRACTOR COMPANY</Text>
      <Pressable style={styles.modelPicker} onPress={() => { clearFieldError('tractorBrand'); setBrandPickerOpen((open) => !open); }} accessibilityRole="button" accessibilityLabel="Choose tractor company"><Text style={[styles.modelPickerText, !tractorBrand && styles.placeholderText]}>{tractorBrand || 'Choose tractor company'}</Text><Ionicons name={brandPickerOpen ? 'chevron-up' : 'chevron-down'} size={20} color="#2563EB" /></Pressable>
      {brandPickerOpen && <View style={styles.modelOptions}>{tractorBrands.map((brand) => <Pressable key={brand} style={[styles.modelOption, tractorBrand === brand && styles.modelOptionSelected]} onPress={() => { clearFieldError('tractorBrand'); setTractorBrand(brand); setBrandPickerOpen(false); }}><Text style={[styles.modelOptionText, tractorBrand === brand && styles.modelOptionTextSelected]}>{brand}</Text>{tractorBrand === brand && <Ionicons name="checkmark-circle" size={19} color="#047857" />}</Pressable>)}</View>}
      <FieldError message={fieldError?.field === 'tractorBrand' ? fieldError.message : undefined} />
      {tractorBrand === 'Other company' && <><AppTextInput style={styles.input} value={customTractorBrand} onChangeText={(value) => { clearFieldError('customTractorBrand'); setCustomTractorBrand(value); }} placeholder="Enter tractor company" /><FieldError message={fieldError?.field === 'customTractorBrand' ? fieldError.message : undefined} /></>}
      <Text style={styles.fieldLabel}>TRACTOR MODEL <Text style={styles.optionalLabel}>(optional)</Text></Text>
      <Pressable style={[styles.modelPicker, !tractorBrand && styles.modelPickerDisabled]} onPress={() => { if (tractorBrand) { clearFieldError('tractorModel'); setModelPickerOpen((open) => !open); } }} accessibilityRole="button" accessibilityLabel="Choose tractor model"><Text style={[styles.modelPickerText, !tractorModel && styles.placeholderText]}>{tractorModel || (tractorBrand ? 'Choose your tractor model' : 'Choose company first')}</Text><Ionicons name={modelPickerOpen ? 'chevron-up' : 'chevron-down'} size={20} color={tractorBrand ? '#2563EB' : '#94A3B8'} /></Pressable>
      {modelPickerOpen && <View style={styles.modelOptions}>{tractorModels.map((model) => <Pressable key={model.name} style={[styles.modelOption, tractorModel === model.name && styles.modelOptionSelected]} onPress={() => { clearFieldError('tractorModel'); setTractorModel(model.name); setHorsepower(model.horsepower); setModelPickerOpen(false); }}><View style={styles.modelOptionCopy}><Text style={[styles.modelOptionText, tractorModel === model.name && styles.modelOptionTextSelected]}>{model.name}</Text>{model.horsepower ? <Text style={styles.modelHorsepower}>{model.horsepower}</Text> : null}</View>{tractorModel === model.name && <Ionicons name="checkmark-circle" size={19} color="#047857" />}</Pressable>)}</View>}
      <FieldError message={fieldError?.field === 'tractorModel' ? fieldError.message : undefined} />
      {tractorModel === 'Other model' && <><AppTextInput style={styles.input} value={customTractorModel} onChangeText={(value) => { clearFieldError('customTractorModel'); setCustomTractorModel(value); }} placeholder="Enter tractor model name" /><FieldError message={fieldError?.field === 'customTractorModel' ? fieldError.message : undefined} /></>}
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
      {attachments.includes('Other') && <><AppTextInput style={styles.input} value={otherAttachment} onChangeText={(value) => { clearFieldError('otherAttachment'); setOtherAttachment(value); }} placeholder="Enter attachment name" /><FieldError message={fieldError?.field === 'otherAttachment' ? fieldError.message : undefined} /></>}
    </> : step === 'rates' ? <>
      <Text style={styles.fieldLabel}>YOUR NAME</Text>
      <AppTextInput style={styles.input} value={firstName} onChangeText={(value) => { clearFieldError('firstName'); setFirstName(value); }} placeholder="Your first name" autoComplete="given-name" />
      <FieldError message={fieldError?.field === 'firstName' ? fieldError.message : undefined} />
      <AppTextInput style={styles.input} value={lastName} onChangeText={setLastName} placeholder="Last name (optional)" autoComplete="family-name" />
      <Text style={styles.helperText}>Farmers will see your name alongside your tractor details.</Text>
      <Text style={styles.fieldLabel}>HOW DO YOU CHARGE?</Text>
      <View style={styles.rateTabs} accessibilityRole="tablist">{RATE_OPTIONS.map((item) => <Pressable key={item.key} style={[styles.rateTab, rateType === item.key && styles.rateTabSelected]} onPress={() => { clearFieldError('rateType'); setRateType(item.key); }} accessibilityRole="tab" aria-selected={rateType === item.key} accessibilityState={{ selected: rateType === item.key }}><Text style={[styles.rateTabText, rateType === item.key && styles.rateTabTextSelected]}>{item.label}</Text></Pressable>)}</View>
      <FieldError message={fieldError?.field === 'rateType' ? fieldError.message : undefined} />
      <Text style={styles.fieldLabel}>RATE AMOUNT</Text>
      <Text style={styles.rateUnit}>{`Currency: ₹ · Per ${rateType}`}</Text>
      <AppTextInput style={styles.input} value={rate} onChangeText={(value) => { clearFieldError('rate'); setRate(value); }} placeholder="Enter amount" placeholderTextColor="#94A3B8" keyboardType="number-pad" />
      <FieldError message={fieldError?.field === 'rate' ? fieldError.message : undefined} />
      <Text style={styles.fieldLabel}>HOW FAR CAN YOU TRAVEL?</Text>
      <View style={styles.chipRow}>{['10', '15', '25'].map((value) => <OptionChip key={value} label={`${value} km`} single selected={travelRadius === value} onPress={() => { clearFieldError('travelRadius'); setTravelRadius(value); }} />)}</View>
      <FieldError message={fieldError?.field === 'travelRadius' ? fieldError.message : undefined} />
      <PlaceAutocompleteField
        label="WORK LOCATION"
        value={address}
        onChangeText={(value) => { clearFieldError('address'); setAddress(value); setMapLink(null); setHomeCoordinates(null); }}
        onSelect={(place) => {
          clearFieldError('address');
          setAddress(place.address);
          setMapLink(place.mapLink);
          setHomeCoordinates({ latitude: place.latitude, longitude: place.longitude });
        }}
        hint={homeCoordinates ? 'Location selected.' : 'Search and select where you start work.'}
      />
      <FieldError message={fieldError?.field === 'address' ? fieldError.message : undefined} />
      <View style={styles.infoBox}><Ionicons name="information-circle-outline" size={18} color="#2563EB" /><Text style={styles.infoText}>Farmers see your rate and travel distance before sending a request.</Text></View>
    </> : <>
      <Text style={styles.fieldLabel}>YOUR NAME</Text>
      <AppTextInput style={styles.input} value={firstName} onChangeText={(value) => { clearFieldError('firstName'); setFirstName(value); }} placeholder="First name" autoComplete="given-name" />
      <FieldError message={fieldError?.field === 'firstName' ? fieldError.message : undefined} />
      <AppTextInput style={styles.input} value={lastName} onChangeText={setLastName} placeholder="Last name" autoComplete="family-name" />
      <PlaceAutocompleteField
        label="HOME LOCATION"
        value={address}
        onChangeText={(value) => { clearFieldError('address'); setAddress(value); setMapLink(null); setHomeCoordinates(null); }}
        onSelect={(place) => {
          clearFieldError('address');
          setAddress(place.address);
          setMapLink(place.mapLink);
          setHomeCoordinates({ latitude: place.latitude, longitude: place.longitude });
        }}
        hint={homeCoordinates ? 'Location selected.' : 'Search and select your location.'}
      />
      <FieldError message={fieldError?.field === 'address' ? fieldError.message : undefined} />
    </>}

    {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
    <View style={styles.actions}>
      <Pressable testID="onboarding-continue" accessibilityRole="button" accessibilityLabel={step === 'farmer' ? 'Finish setup' : 'Continue'} accessibilityState={{ disabled: loading, busy: loading }} style={[styles.continueButton, loading && styles.disabled]} onPress={() => {
        continueSetup();
      }} disabled={loading}>
        {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.continueText}>{step === 'farmer' ? 'Finish setup' : 'Continue'}</Text>}
      </Pressable>
    </View>
  </ScrollView>;
}

function SetupChoice({ selected, icon, title, description, onPress }: { selected: boolean; icon: keyof typeof MaterialCommunityIcons.glyphMap; title: string; description: string; onPress: () => void }) {
  return <Pressable style={[styles.setupChoice, selected && styles.setupChoiceSelected]} onPress={onPress} accessibilityRole="radio" accessibilityLabel={title} accessibilityHint={description} accessibilityState={{ checked: selected }}>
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

function OptionChip({ label, selected, single = false, onPress }: { label: string; selected: boolean; single?: boolean; onPress: () => void }) {
  return <Pressable style={[styles.optionChip, selected && styles.optionChipSelected]} onPress={onPress} accessibilityRole={single ? 'radio' : 'checkbox'} accessibilityState={{ checked: selected }}><Text style={[styles.optionChipText, selected && styles.optionChipTextSelected]}>{label}</Text></Pressable>;
}

function FieldError({ message }: { message?: string }) {
  return message ? <Text style={styles.fieldError} accessibilityRole="alert">{message}</Text> : null;
}

const styles = StyleSheet.create({
  choiceList: { gap: spacing.md },
  page: { flexGrow: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.xl, backgroundColor: 'transparent' },
  topBar: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, marginBottom: spacing.lg },
  titleBlock: { flex: 1 },
  stepBackButton: { ...appHeaderButton },
  title: { color: colors.text, fontSize: 27, lineHeight: 34, fontWeight: '800', letterSpacing: -0.5 },
  titleAccent: { color: colors.primary },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 21, marginTop: 4 },
  roleCard: { minHeight: 96, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: spacing.lg, marginBottom: 14, flexDirection: 'row', alignItems: 'center', gap: spacing.md, ...shadows.card },
  selectedCard: { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.primarySoft },
  setupChoice: { minHeight: 88, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, padding: 14, marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: spacing.md, ...shadows.card },
  setupChoiceSelected: { borderColor: colors.primary, borderWidth: 2, backgroundColor: colors.primarySoft },
  setupChoiceIcon: { width: 46, height: 46, borderRadius: radii.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  tractorTrolleyIcon: { flexDirection: 'row', alignItems: 'center', gap: 1 },
  setupChoiceCopy: { flex: 1 },
  setupChoiceTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
  setupChoiceDescription: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 3 },
  setupChoiceCheck: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  setupChoiceCheckSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  roleIcon: { width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  roleCheck: { width: 27, height: 27, borderRadius: 8, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  roleCheckSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  roleCopy: { flex: 1 },
  roleTitle: { color: colors.text, fontSize: 18, fontWeight: '700' },
  roleDescription: { color: colors.muted, fontSize: 14, marginTop: 4 },
  fieldLabel: { color: colors.muted, fontWeight: '700', fontSize: 13, letterSpacing: 0.5, marginTop: 16, marginBottom: 8 },
  optionalLabel: { color: '#98A2B3', fontWeight: '500', letterSpacing: 0 },
  languageRow: { flexDirection: 'column', gap: 14 },
  languageChoice: { minHeight: 64, paddingHorizontal: 16, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', ...shadows.card },
  languageCopy: { alignItems: 'flex-start', gap: 3 },
  languageSelected: { borderColor: colors.primary, borderWidth: 2 },
  languageDisabled: { opacity: 0.55 },
  languageRadio: { width: 28, height: 28, borderWidth: 2, borderColor: colors.border, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  languageRadioSelected: { borderColor: colors.primary },
  languageRadioDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary },
  languageText: { color: colors.text, fontWeight: '600', fontSize: 17 },
  languageTranslation: { color: colors.muted, fontWeight: '500', fontSize: 14 },
  input: { minHeight: 54, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, backgroundColor: colors.surface, paddingHorizontal: 16, paddingVertical: 13, color: colors.text, fontSize: 16, marginBottom: 10 },
  modelPicker: { minHeight: 54, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, backgroundColor: colors.surface, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  modelPickerDisabled: { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
  modelPickerText: { color: colors.text, fontSize: 15, flex: 1 },
  placeholderText: { color: '#98A2B3' },
  modelOptions: { borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, backgroundColor: colors.surface, overflow: 'hidden', marginBottom: 14 },
  modelOption: { minHeight: 48, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.primarySoft },
  modelOptionSelected: { backgroundColor: colors.primarySoft },
  modelOptionCopy: { flex: 1 },
  modelOptionText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  modelOptionTextSelected: { color: colors.primary, fontWeight: '800' },
  modelHorsepower: { color: colors.muted, fontSize: 11, marginTop: 3 },
  helperText: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: -2, marginBottom: 8 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginBottom: 8 },
  rateTabs: { flexDirection: 'row', backgroundColor: colors.primarySoft, borderRadius: radii.md, padding: 4, gap: 4, marginBottom: 16 },
  rateTab: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  rateTabSelected: { backgroundColor: colors.primary, ...shadows.card },
  rateTabText: { color: '#475569', fontSize: 12, fontWeight: '700' },
  rateTabTextSelected: { color: '#FFFFFF' },
  rateUnit: { color: colors.muted, fontSize: 12, marginTop: -4, marginBottom: 8 },
  optionChip: { minHeight: 44, justifyContent: 'center', borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 13, paddingVertical: 8 },
  optionChipSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  optionChipText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  optionChipTextSelected: { color: '#FFFFFF' },
  infoBox: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.primarySoft, borderRadius: radii.md, padding: 13, marginTop: 8 },
  infoText: { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 17 },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 8 },
  error: { color: colors.danger, fontSize: 13, marginTop: 14 },
  fieldError: { color: colors.danger, fontSize: 12, lineHeight: 17, marginTop: -4, marginBottom: 8 },
  actions: { flexDirection: 'row', marginTop: 'auto', paddingTop: spacing.xl },
  backButton: { minHeight: 56, borderRadius: radii.xl, paddingHorizontal: 20, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  backText: { color: colors.text, fontWeight: '700' },
  continueButton: { flex: 1, minHeight: 56, borderRadius: radii.lg, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.primary, ...shadows.card },
  continueText: { color: '#FFFFFF', fontWeight: '700', fontSize: 16 },
  disabled: { opacity: 0.65 },
});
