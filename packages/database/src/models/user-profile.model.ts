import { Schema, model, type Model, type Types } from 'mongoose';
import {
  FIELD_SENSITIVITIES,
  type CustomAnswerEntry,
  type EducationEntry,
  type ExperienceEntry,
  type ProfilePersonal,
  type ProjectEntry,
  type SkillEntry,
} from '@applymate/shared-types';

export interface FieldPolicyOverrideEntry {
  key: string;
  canShareWithAI: boolean;
  canUseForAnswerGeneration: boolean;
  requiresUserApproval: boolean;
}

export interface UserProfileDocument {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  personal: ProfilePersonal;
  education: EducationEntry[];
  experience: ExperienceEntry[];
  skills: SkillEntry[];
  projects: ProjectEntry[];
  customAnswers: CustomAnswerEntry[];
  fieldPolicyOverrides: FieldPolicyOverrideEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const personalSchema = new Schema<ProfilePersonal>(
  {
    fullName: { type: String, trim: true, maxlength: 120 },
    firstName: { type: String, trim: true, maxlength: 80 },
    middleName: { type: String, trim: true, maxlength: 80 },
    lastName: { type: String, trim: true, maxlength: 80 },
    email: { type: String, trim: true, lowercase: true, maxlength: 254 },
    phoneCountryCode: { type: String, trim: true, maxlength: 8 },
    phone: { type: String, trim: true, maxlength: 40 },
    location: { type: String, trim: true, maxlength: 160 },
    city: { type: String, trim: true, maxlength: 100 },
    state: { type: String, trim: true, maxlength: 100 },
    country: { type: String, trim: true, maxlength: 100 },
    postalCode: { type: String, trim: true, maxlength: 24 },
    linkedinUrl: { type: String, trim: true, maxlength: 500 },
    githubUrl: { type: String, trim: true, maxlength: 500 },
    portfolioUrl: { type: String, trim: true, maxlength: 500 },
    websiteUrl: { type: String, trim: true, maxlength: 500 },
    summary: { type: String, trim: true, maxlength: 2000 },
    workAuthorization: { type: String, trim: true, maxlength: 160 },
    requiresSponsorship: { type: Boolean },
    willingToRelocate: { type: Boolean },
    salaryExpectation: { type: String, trim: true, maxlength: 120 },
    currentSalary: { type: String, trim: true, maxlength: 120 },
    salaryCurrency: { type: String, trim: true, maxlength: 16 },
    totalExperienceYears: { type: String, trim: true, maxlength: 10 },
    totalExperienceMonths: { type: String, trim: true, maxlength: 4 },
    preferredLocations: { type: String, trim: true, maxlength: 240 },
    gender: { type: String, trim: true, maxlength: 60 },
    dateOfBirth: { type: String, trim: true, maxlength: 32 },
    earliestStartDate: { type: String, trim: true, maxlength: 32 },
    noticePeriod: { type: String, trim: true, maxlength: 80 },
    pronouns: { type: String, trim: true, maxlength: 40 },
  },
  { _id: false },
);

const educationSchema = new Schema<EducationEntry>(
  {
    id: { type: String, required: true, maxlength: 64 },
    institution: { type: String, required: true, trim: true, maxlength: 200 },
    degree: { type: String, required: true, trim: true, maxlength: 160 },
    fieldOfStudy: { type: String, trim: true, maxlength: 160 },
    location: { type: String, trim: true, maxlength: 160 },
    startDate: { type: String, trim: true, maxlength: 32 },
    endDate: { type: String, trim: true, maxlength: 32 },
    currentlyStudying: { type: Boolean },
    gpa: { type: String, trim: true, maxlength: 20 },
    description: { type: String, trim: true, maxlength: 2000 },
  },
  { _id: false },
);

const experienceSchema = new Schema<ExperienceEntry>(
  {
    id: { type: String, required: true, maxlength: 64 },
    company: { type: String, required: true, trim: true, maxlength: 200 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    employmentType: { type: String, trim: true, maxlength: 60 },
    location: { type: String, trim: true, maxlength: 160 },
    startDate: { type: String, trim: true, maxlength: 32 },
    endDate: { type: String, trim: true, maxlength: 32 },
    currentlyWorking: { type: Boolean },
    description: { type: String, trim: true, maxlength: 4000 },
    highlights: { type: [String], default: undefined },
  },
  { _id: false },
);

const skillSchema = new Schema<SkillEntry>(
  {
    id: { type: String, required: true, maxlength: 64 },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    category: { type: String, trim: true, maxlength: 80 },
    proficiency: { type: String, enum: ['beginner', 'intermediate', 'advanced', 'expert'] },
    yearsOfExperience: { type: Number, min: 0, max: 80 },
  },
  { _id: false },
);

const projectSchema = new Schema<ProjectEntry>(
  {
    id: { type: String, required: true, maxlength: 64 },
    name: { type: String, required: true, trim: true, maxlength: 160 },
    role: { type: String, trim: true, maxlength: 120 },
    url: { type: String, trim: true, maxlength: 500 },
    repositoryUrl: { type: String, trim: true, maxlength: 500 },
    startDate: { type: String, trim: true, maxlength: 32 },
    endDate: { type: String, trim: true, maxlength: 32 },
    description: { type: String, trim: true, maxlength: 3000 },
    technologies: { type: [String], default: undefined },
  },
  { _id: false },
);

const customAnswerSchema = new Schema<CustomAnswerEntry>(
  {
    id: { type: String, required: true, maxlength: 64 },
    key: { type: String, required: true, trim: true, maxlength: 80 },
    question: { type: String, required: true, trim: true, maxlength: 500 },
    answer: { type: String, trim: true, maxlength: 4000, default: '' },
    category: { type: String, trim: true, maxlength: 80 },
    sensitivity: { type: String, enum: FIELD_SENSITIVITIES, default: 'sensitive' },
    requiresApproval: { type: Boolean, default: true },
  },
  { _id: false },
);

const fieldPolicyOverrideSchema = new Schema<FieldPolicyOverrideEntry>(
  {
    key: { type: String, required: true, trim: true, maxlength: 120 },
    canShareWithAI: { type: Boolean, required: true },
    canUseForAnswerGeneration: { type: Boolean, required: true },
    requiresUserApproval: { type: Boolean, required: true },
  },
  { _id: false },
);

const userProfileSchema = new Schema<UserProfileDocument>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    personal: {
      type: personalSchema,
      default: () => ({}),
      required: true,
    },
    education: {
      type: [educationSchema],
      default: () => [],
      required: true,
    },
    experience: {
      type: [experienceSchema],
      default: () => [],
      required: true,
    },
    skills: {
      type: [skillSchema],
      default: () => [],
      required: true,
    },
    projects: {
      type: [projectSchema],
      default: () => [],
      required: true,
    },
    customAnswers: {
      type: [customAnswerSchema],
      default: () => [],
      required: true,
    },
    // Stored as an array so dotted keys like "personal.fullName" never conflict with MongoDB dot paths.
    fieldPolicyOverrides: {
      type: [fieldPolicyOverrideSchema],
      default: () => [],
      required: true,
    },
  },
  {
    collection: 'user_profiles',
    timestamps: true,
    versionKey: false,
  },
);

export const UserProfileModel: Model<UserProfileDocument> =
  (globalThis as { __applymateUserProfileModel?: Model<UserProfileDocument> })
    .__applymateUserProfileModel || model<UserProfileDocument>('UserProfile', userProfileSchema);

(
  globalThis as { __applymateUserProfileModel?: Model<UserProfileDocument> }
).__applymateUserProfileModel = UserProfileModel;
