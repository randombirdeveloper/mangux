export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type TableRelationship = {
  foreignKeyName: string;
  columns: string[];
  isOneToOne?: boolean;
  referencedRelation: string;
  referencedColumns: string[];
};

export type Database = {
  public: {
    Tables: {
      catalog_response_cache: {
        Row: {
          cache_key: string;
          provider: string;
          media_id: string;
          policy_version: number;
          payload: Json;
          fetched_at: string;
          expires_at: string;
        };
        Insert: {
          cache_key: string;
          provider: string;
          media_id: string;
          policy_version: number;
          payload: Json;
          fetched_at: string;
          expires_at: string;
        };
        Update: {
          cache_key?: string;
          provider?: string;
          media_id?: string;
          policy_version?: number;
          payload?: Json;
          fetched_at?: string;
          expires_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media: {
        Row: {
          id: string;
          kind: string;
          tracking_format: string;
          original_title: string;
          titles: Json;
          overview: Json;
          poster_url: string | null;
          backdrop_url: string | null;
          release_date: string | null;
          release_date_precision: string;
          release_year: number | null;
          release_status: string;
          genres: string[];
          origin_country: string | null;
          original_language: string | null;
          age_rating: string | null;
          total_units: number | null;
          total_volumes: number | null;
          runtime_minutes: number | null;
          average_unit_runtime_minutes: number | null;
          source_rating_provider: string | null;
          source_rating_score: number | null;
          source_rating_scale: number | null;
          source_rating_votes: number | null;
          provider: string;
          attribution: string | null;
          is_manual: boolean;
          owner_user_id: string | null;
          is_tombstoned: boolean;
          tombstoned_at: string | null;
          merged_into_media_id: string | null;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          kind: string;
          tracking_format: string;
          original_title: string;
          titles?: Json;
          overview?: Json;
          poster_url?: string | null;
          backdrop_url?: string | null;
          release_date?: string | null;
          release_date_precision?: string;
          release_year?: number | null;
          release_status?: string;
          genres?: string[];
          origin_country?: string | null;
          original_language?: string | null;
          age_rating?: string | null;
          total_units?: number | null;
          total_volumes?: number | null;
          runtime_minutes?: number | null;
          average_unit_runtime_minutes?: number | null;
          source_rating_provider?: string | null;
          source_rating_score?: number | null;
          source_rating_scale?: number | null;
          source_rating_votes?: number | null;
          provider: string;
          attribution?: string | null;
          is_manual?: boolean;
          owner_user_id?: string | null;
          is_tombstoned?: boolean;
          tombstoned_at?: string | null;
          merged_into_media_id?: string | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          kind?: string;
          tracking_format?: string;
          original_title?: string;
          titles?: Json;
          overview?: Json;
          poster_url?: string | null;
          backdrop_url?: string | null;
          release_date?: string | null;
          release_date_precision?: string;
          release_year?: number | null;
          release_status?: string;
          genres?: string[];
          origin_country?: string | null;
          original_language?: string | null;
          age_rating?: string | null;
          total_units?: number | null;
          total_volumes?: number | null;
          runtime_minutes?: number | null;
          average_unit_runtime_minutes?: number | null;
          source_rating_provider?: string | null;
          source_rating_score?: number | null;
          source_rating_scale?: number | null;
          source_rating_votes?: number | null;
          provider?: string;
          attribution?: string | null;
          is_manual?: boolean;
          owner_user_id?: string | null;
          is_tombstoned?: boolean;
          tombstoned_at?: string | null;
          merged_into_media_id?: string | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_aliases: {
        Row: {
          id: string;
          media_id: string;
          alias: string;
          normalized_alias: string;
          locale: string | null;
          is_primary: boolean;
          source_provider: string;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          alias: string;
          normalized_alias: string;
          locale?: string | null;
          is_primary?: boolean;
          source_provider: string;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          alias?: string;
          normalized_alias?: string;
          locale?: string | null;
          is_primary?: boolean;
          source_provider?: string;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_relations: {
        Row: {
          id: string;
          source_media_id: string;
          target_media_id: string;
          relation_type: string;
          source_provider: string;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          source_media_id: string;
          target_media_id: string;
          relation_type: string;
          source_provider: string;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          source_media_id?: string;
          target_media_id?: string;
          relation_type?: string;
          source_provider?: string;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      provider_items: {
        Row: {
          id: string;
          media_id: string;
          provider: string;
          namespace: string;
          external_id: string;
          fetched_at: string;
          last_checked_at: string;
          policy_version: number;
          expires_at: string | null;
          content_hash: string;
          match_confidence: number;
          is_tombstoned: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          provider: string;
          namespace: string;
          external_id: string;
          fetched_at?: string;
          last_checked_at?: string;
          policy_version?: number;
          expires_at?: string | null;
          content_hash: string;
          match_confidence?: number;
          is_tombstoned?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          provider?: string;
          namespace?: string;
          external_id?: string;
          fetched_at?: string;
          last_checked_at?: string;
          policy_version?: number;
          expires_at?: string | null;
          content_hash?: string;
          match_confidence?: number;
          is_tombstoned?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_sources: {
        Row: {
          id: string;
          media_id: string;
          field_group: string;
          provider: string;
          namespace: string;
          external_id: string;
          fetched_at: string;
          last_checked_at: string;
          policy_version: number;
          expires_at: string | null;
          content_hash: string;
          match_confidence: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          field_group: string;
          provider: string;
          namespace: string;
          external_id: string;
          fetched_at?: string;
          last_checked_at?: string;
          policy_version?: number;
          expires_at?: string | null;
          content_hash: string;
          match_confidence?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          field_group?: string;
          provider?: string;
          namespace?: string;
          external_id?: string;
          fetched_at?: string;
          last_checked_at?: string;
          policy_version?: number;
          expires_at?: string | null;
          content_hash?: string;
          match_confidence?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_seasons: {
        Row: {
          id: string;
          media_id: string;
          season_number: number;
          provider_season_id: string | null;
          title: string | null;
          is_special: boolean;
          unit_count: number | null;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          season_number: number;
          provider_season_id?: string | null;
          title?: string | null;
          is_special?: boolean;
          unit_count?: number | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          season_number?: number;
          provider_season_id?: string | null;
          title?: string | null;
          is_special?: boolean;
          unit_count?: number | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_units: {
        Row: {
          id: string;
          media_id: string;
          season_id: string | null;
          unit_type: string;
          provider_unit_id: string | null;
          number_label: string;
          sort_key: number;
          title: string | null;
          overview: string | null;
          runtime_minutes: number | null;
          runtime_is_estimate: boolean;
          is_special: boolean;
          is_released: boolean;
          release_date: string | null;
          source_rating_score: number | null;
          source_rating_scale: number | null;
          source_rating_votes: number | null;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          season_id?: string | null;
          unit_type: string;
          provider_unit_id?: string | null;
          number_label: string;
          sort_key: number;
          title?: string | null;
          overview?: string | null;
          runtime_minutes?: number | null;
          runtime_is_estimate?: boolean;
          is_special?: boolean;
          is_released?: boolean;
          release_date?: string | null;
          source_rating_score?: number | null;
          source_rating_scale?: number | null;
          source_rating_votes?: number | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          season_id?: string | null;
          unit_type?: string;
          provider_unit_id?: string | null;
          number_label?: string;
          sort_key?: number;
          title?: string | null;
          overview?: string | null;
          runtime_minutes?: number | null;
          runtime_is_estimate?: boolean;
          is_special?: boolean;
          is_released?: boolean;
          release_date?: string | null;
          source_rating_score?: number | null;
          source_rating_scale?: number | null;
          source_rating_votes?: number | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_videos: {
        Row: {
          id: string;
          media_id: string;
          provider: string;
          provider_video_id: string | null;
          site: string;
          video_key: string;
          video_type: string;
          title: string;
          language: string | null;
          is_official: boolean;
          published_at: string | null;
          thumbnail_url: string | null;
          sort_order: number;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          provider: string;
          provider_video_id?: string | null;
          site: string;
          video_key: string;
          video_type: string;
          title: string;
          language?: string | null;
          is_official?: boolean;
          published_at?: string | null;
          thumbnail_url?: string | null;
          sort_order?: number;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          provider?: string;
          provider_video_id?: string | null;
          site?: string;
          video_key?: string;
          video_type?: string;
          title?: string;
          language?: string | null;
          is_official?: boolean;
          published_at?: string | null;
          thumbnail_url?: string | null;
          sort_order?: number;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      media_credits: {
        Row: {
          id: string;
          media_id: string;
          provider: string;
          provider_person_id: string | null;
          person_name: string;
          character_name: string | null;
          role_kind: string;
          billing_order: number;
          profile_url: string | null;
          voice_language: string | null;
          episode_count: number | null;
          policy_version: number;
          expires_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          media_id: string;
          provider: string;
          provider_person_id?: string | null;
          person_name: string;
          character_name?: string | null;
          role_kind?: string;
          billing_order?: number;
          profile_url?: string | null;
          voice_language?: string | null;
          episode_count?: number | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          media_id?: string;
          provider?: string;
          provider_person_id?: string | null;
          person_name?: string;
          character_name?: string | null;
          role_kind?: string;
          billing_order?: number;
          profile_url?: string | null;
          voice_language?: string | null;
          episode_count?: number | null;
          policy_version?: number;
          expires_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      user_media: {
        Row: {
          id: string;
          user_id: string;
          media_id: string;
          media_kind: string;
          tracking_format: string;
          status: string;
          score: number | null;
          is_favorite: boolean;
          private_note: string | null;
          show_in_showcase: boolean;
          active_run_id: string;
          run_count: number;
          chapter_progress_mode: string;
          chapter_counter: number;
          chapter_last_label: string | null;
          volume_count: number;
          episode_season_number: number | null;
          episode_number: number | null;
          is_manual: boolean;
          snapshot_title: string;
          snapshot_poster_url: string | null;
          revision: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          media_id: string;
          media_kind: string;
          tracking_format: string;
          status?: string;
          score?: number | null;
          is_favorite?: boolean;
          private_note?: string | null;
          show_in_showcase?: boolean;
          active_run_id?: string;
          run_count?: number;
          chapter_progress_mode?: string;
          chapter_counter?: number;
          chapter_last_label?: string | null;
          volume_count?: number;
          episode_season_number?: number | null;
          episode_number?: number | null;
          is_manual?: boolean;
          snapshot_title: string;
          snapshot_poster_url?: string | null;
          revision?: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          media_id?: string;
          media_kind?: string;
          tracking_format?: string;
          status?: string;
          score?: number | null;
          is_favorite?: boolean;
          private_note?: string | null;
          show_in_showcase?: boolean;
          active_run_id?: string;
          run_count?: number;
          chapter_progress_mode?: string;
          chapter_counter?: number;
          chapter_last_label?: string | null;
          volume_count?: number;
          episode_season_number?: number | null;
          episode_number?: number | null;
          is_manual?: boolean;
          snapshot_title?: string;
          snapshot_poster_url?: string | null;
          revision?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      user_unit_progress: {
        Row: {
          id: string;
          user_id: string;
          media_id: string;
          unit_id: string;
          run_id: string;
          unit_type: string;
          runtime_minutes: number | null;
          runtime_is_estimate: boolean;
          completed_at: string;
          undone_at: string | null;
          last_action_id: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          media_id: string;
          unit_id: string;
          run_id: string;
          unit_type: string;
          runtime_minutes?: number | null;
          runtime_is_estimate?: boolean;
          completed_at?: string;
          undone_at?: string | null;
          last_action_id: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          media_id?: string;
          unit_id?: string;
          run_id?: string;
          unit_type?: string;
          runtime_minutes?: number | null;
          runtime_is_estimate?: boolean;
          completed_at?: string;
          undone_at?: string | null;
          last_action_id?: string;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      tracking_events: {
        Row: {
          id: string;
          user_id: string;
          action_id: string;
          media_id: string;
          run_id: string;
          event_type: string;
          payload: Json;
          payload_hash: string;
          expected_revision: number;
          resulting_revision: number;
          result_snapshot: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          action_id: string;
          media_id: string;
          run_id: string;
          event_type: string;
          payload: Json;
          payload_hash: string;
          expected_revision: number;
          resulting_revision: number;
          result_snapshot?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          action_id?: string;
          media_id?: string;
          run_id?: string;
          event_type?: string;
          payload?: Json;
          payload_hash?: string;
          expected_revision?: number;
          resulting_revision?: number;
          result_snapshot?: Json;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      profiles: {
        Row: {
          id: string;
          handle: string;
          normalized_handle: string;
          display_name: string;
          bio: string | null;
          avatar_path: string | null;
          public_avatar_url: string | null;
          visibility: string;
          show_stats: boolean;
          show_showcase: boolean;
          birth_date: string | null;
          is_deleted: boolean;
          deleted_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          handle: string;
          normalized_handle: string;
          display_name: string;
          bio?: string | null;
          avatar_path?: string | null;
          public_avatar_url?: string | null;
          visibility?: string;
          show_stats?: boolean;
          show_showcase?: boolean;
          birth_date?: string | null;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          handle?: string;
          normalized_handle?: string;
          display_name?: string;
          bio?: string | null;
          avatar_path?: string | null;
          public_avatar_url?: string | null;
          visibility?: string;
          show_stats?: boolean;
          show_showcase?: boolean;
          birth_date?: string | null;
          is_deleted?: boolean;
          deleted_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      reserved_handles: {
        Row: {
          normalized_handle: string;
          reason: string;
          created_at: string;
        };
        Insert: {
          normalized_handle: string;
          reason?: string;
          created_at?: string;
        };
        Update: {
          normalized_handle?: string;
          reason?: string;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      retired_handles: {
        Row: {
          normalized_handle: string;
          previous_user_id: string | null;
          retired_at: string;
        };
        Insert: {
          normalized_handle: string;
          previous_user_id?: string | null;
          retired_at?: string;
        };
        Update: {
          normalized_handle?: string;
          previous_user_id?: string | null;
          retired_at?: string;
        };
        Relationships: TableRelationship[];
      };
      user_preferences: {
        Row: {
          user_id: string;
          ui_language: string;
          content_language: string;
          discover_region: string;
          theme_mode: string;
          dark_surface: string;
          light_surface: string;
          accent_color: string;
          safe_mode: boolean;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          ui_language?: string;
          content_language?: string;
          discover_region?: string;
          theme_mode?: string;
          dark_surface?: string;
          light_surface?: string;
          accent_color?: string;
          safe_mode?: boolean;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          ui_language?: string;
          content_language?: string;
          discover_region?: string;
          theme_mode?: string;
          dark_surface?: string;
          light_surface?: string;
          accent_color?: string;
          safe_mode?: boolean;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      profile_highlights: {
        Row: {
          id: string;
          user_id: string;
          media_id: string;
          position: number;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          media_id: string;
          position: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          media_id?: string;
          position?: number;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      user_stats: {
        Row: {
          user_id: string;
          total_watch_minutes: number;
          estimated_watch_minutes: number;
          watch_runtime_coverage_ratio: number;
          completed_movies: number;
          completed_episodes: number;
          chapters_read: number;
          volumes_read: number;
          counts_by_kind: Json;
          average_score_out_of_ten: number | null;
          computed_revision: number;
          updated_at: string;
        };
        Insert: {
          user_id: string;
          total_watch_minutes?: number;
          estimated_watch_minutes?: number;
          watch_runtime_coverage_ratio?: number;
          completed_movies?: number;
          completed_episodes?: number;
          chapters_read?: number;
          volumes_read?: number;
          counts_by_kind?: Json;
          average_score_out_of_ten?: number | null;
          computed_revision?: number;
          updated_at?: string;
        };
        Update: {
          user_id?: string;
          total_watch_minutes?: number;
          estimated_watch_minutes?: number;
          watch_runtime_coverage_ratio?: number;
          completed_movies?: number;
          completed_episodes?: number;
          chapters_read?: number;
          volumes_read?: number;
          counts_by_kind?: Json;
          average_score_out_of_ten?: number | null;
          computed_revision?: number;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      catalog_search: {
        Row: {
          media_id: string;
          kind: string;
          provider: string;
          normalized_title: string;
          normalized_aliases: string;
          external_id_tokens: string[];
          search_vector: string;
          release_year: number | null;
          genres: string[];
          popularity_score: number;
          source_rating_score: number | null;
          is_adult: boolean;
          is_tombstoned: boolean;
          policy_version: number;
          expires_at: string | null;
          updated_at: string;
        };
        Insert: {
          media_id: string;
          kind: string;
          provider: string;
          normalized_title: string;
          normalized_aliases?: string;
          external_id_tokens?: string[];
          search_vector: string;
          release_year?: number | null;
          genres?: string[];
          popularity_score?: number;
          source_rating_score?: number | null;
          is_adult?: boolean;
          is_tombstoned?: boolean;
          policy_version?: number;
          expires_at?: string | null;
          updated_at?: string;
        };
        Update: {
          media_id?: string;
          kind?: string;
          provider?: string;
          normalized_title?: string;
          normalized_aliases?: string;
          external_id_tokens?: string[];
          search_vector?: string;
          release_year?: number | null;
          genres?: string[];
          popularity_score?: number;
          source_rating_score?: number | null;
          is_adult?: boolean;
          is_tombstoned?: boolean;
          policy_version?: number;
          expires_at?: string | null;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      discovery_shelves: {
        Row: {
          id: string;
          shelf_key: string;
          kind: string | null;
          locale: string;
          region: string;
          sort_mode: string;
          time_window: string | null;
          provider: string;
          media_id: string;
          rank_position: number;
          snapshot_version: string;
          policy_version: number;
          expires_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          shelf_key: string;
          kind?: string | null;
          locale: string;
          region: string;
          sort_mode: string;
          time_window?: string | null;
          provider: string;
          media_id: string;
          rank_position: number;
          snapshot_version: string;
          policy_version?: number;
          expires_at?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          shelf_key?: string;
          kind?: string | null;
          locale?: string;
          region?: string;
          sort_mode?: string;
          time_window?: string | null;
          provider?: string;
          media_id?: string;
          rank_position?: number;
          snapshot_version?: string;
          policy_version?: number;
          expires_at?: string | null;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      provider_policy: {
        Row: {
          provider: string;
          policy_version: number;
          kill_switch: boolean;
          default_mode: string;
          field_capabilities: Json;
          allowed_kinds: string[];
          allow_public_profile: boolean;
          allow_client_storage: boolean;
          allow_image_cache: boolean;
          allow_tier_local_ref: boolean;
          allow_tier_remote_ref: boolean;
          allow_tier_public_text: boolean;
          allow_tier_public_poster: boolean;
          allow_tier_template_clone: boolean;
          no_store: boolean;
          max_ttl_seconds: number;
          attribution_text: string | null;
          terms_url: string | null;
          verified_at: string | null;
          recheck_due_at: string | null;
          updated_at: string;
        };
        Insert: {
          provider: string;
          policy_version?: number;
          kill_switch?: boolean;
          default_mode?: string;
          field_capabilities?: Json;
          allowed_kinds?: string[];
          allow_public_profile?: boolean;
          allow_client_storage?: boolean;
          allow_image_cache?: boolean;
          allow_tier_local_ref?: boolean;
          allow_tier_remote_ref?: boolean;
          allow_tier_public_text?: boolean;
          allow_tier_public_poster?: boolean;
          allow_tier_template_clone?: boolean;
          no_store?: boolean;
          max_ttl_seconds?: number;
          attribution_text?: string | null;
          terms_url?: string | null;
          verified_at?: string | null;
          recheck_due_at?: string | null;
          updated_at?: string;
        };
        Update: {
          provider?: string;
          policy_version?: number;
          kill_switch?: boolean;
          default_mode?: string;
          field_capabilities?: Json;
          allowed_kinds?: string[];
          allow_public_profile?: boolean;
          allow_client_storage?: boolean;
          allow_image_cache?: boolean;
          allow_tier_local_ref?: boolean;
          allow_tier_remote_ref?: boolean;
          allow_tier_public_text?: boolean;
          allow_tier_public_poster?: boolean;
          allow_tier_template_clone?: boolean;
          no_store?: boolean;
          max_ttl_seconds?: number;
          attribution_text?: string | null;
          terms_url?: string | null;
          verified_at?: string | null;
          recheck_due_at?: string | null;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      provider_checkpoints: {
        Row: {
          id: string;
          provider: string;
          operation: string;
          locale: string;
          region: string;
          cursor_value: string | null;
          window_start: string | null;
          window_end: string | null;
          last_content_hash: string | null;
          policy_version: number;
          status: string;
          retry_count: number;
          next_retry_at: string | null;
          updated_at: string;
        };
        Insert: {
          id?: string;
          provider: string;
          operation: string;
          locale?: string;
          region?: string;
          cursor_value?: string | null;
          window_start?: string | null;
          window_end?: string | null;
          last_content_hash?: string | null;
          policy_version?: number;
          status?: string;
          retry_count?: number;
          next_retry_at?: string | null;
          updated_at?: string;
        };
        Update: {
          id?: string;
          provider?: string;
          operation?: string;
          locale?: string;
          region?: string;
          cursor_value?: string | null;
          window_start?: string | null;
          window_end?: string | null;
          last_content_hash?: string | null;
          policy_version?: number;
          status?: string;
          retry_count?: number;
          next_retry_at?: string | null;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      catalog_dead_letter_jobs: {
        Row: {
          id: string;
          job_key: string;
          provider: string;
          operation: string;
          job_payload: Json;
          error_code: string;
          error_message: string;
          attempt_count: number;
          failed_at: string;
          resolved_at: string | null;
        };
        Insert: {
          id?: string;
          job_key: string;
          provider: string;
          operation: string;
          job_payload: Json;
          error_code: string;
          error_message: string;
          attempt_count?: number;
          failed_at?: string;
          resolved_at?: string | null;
        };
        Update: {
          id?: string;
          job_key?: string;
          provider?: string;
          operation?: string;
          job_payload?: Json;
          error_code?: string;
          error_message?: string;
          attempt_count?: number;
          failed_at?: string;
          resolved_at?: string | null;
        };
        Relationships: TableRelationship[];
      };
      merge_candidates: {
        Row: {
          id: string;
          left_media_id: string;
          right_media_id: string;
          confidence: number;
          match_reason: string;
          status: string;
          reviewed_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          left_media_id: string;
          right_media_id: string;
          confidence: number;
          match_reason: string;
          status?: string;
          reviewed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          left_media_id?: string;
          right_media_id?: string;
          confidence?: number;
          match_reason?: string;
          status?: string;
          reviewed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      guest_merge_batches: {
        Row: {
          id: string;
          user_id: string;
          batch_id: string;
          payload_hash: string;
          merged_count: number;
          conflict_count: number;
          result_summary: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          batch_id: string;
          payload_hash: string;
          merged_count?: number;
          conflict_count?: number;
          result_summary?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          batch_id?: string;
          payload_hash?: string;
          merged_count?: number;
          conflict_count?: number;
          result_summary?: Json;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      account_export_requests: {
        Row: {
          id: string;
          user_id: string;
          status: string;
          storage_object_path: string | null;
          requested_at: string;
          completed_at: string | null;
          expires_at: string | null;
          claimed_at: string | null;
          claimed_by: string | null;
          attempt_count: number;
          max_attempts: number;
          next_retry_at: string | null;
          schema_version: number;
          snapshot_revision: number;
        };
        Insert: {
          id?: string;
          user_id: string;
          status?: string;
          storage_object_path?: string | null;
          requested_at?: string;
          completed_at?: string | null;
          expires_at?: string | null;
          claimed_at?: string | null;
          claimed_by?: string | null;
          attempt_count?: number;
          max_attempts?: number;
          next_retry_at?: string | null;
          schema_version?: number;
          snapshot_revision?: number;
        };
        Update: {
          id?: string;
          user_id?: string;
          status?: string;
          storage_object_path?: string | null;
          requested_at?: string;
          completed_at?: string | null;
          expires_at?: string | null;
          claimed_at?: string | null;
          claimed_by?: string | null;
          attempt_count?: number;
          max_attempts?: number;
          next_retry_at?: string | null;
          schema_version?: number;
          snapshot_revision?: number;
        };
        Relationships: TableRelationship[];
      };
      account_deletion_requests: {
        Row: {
          id: string;
          user_id: string;
          status: string;
          confirmation_token_hash: string;
          requested_at: string;
          completed_at: string | null;
          claimed_at: string | null;
          claimed_by: string | null;
          attempt_count: number;
          max_attempts: number;
          next_retry_at: string | null;
          last_error: string | null;
          status_token_hash: string | null;
        };
        Insert: {
          id?: string;
          user_id: string;
          status?: string;
          confirmation_token_hash: string;
          requested_at?: string;
          completed_at?: string | null;
          claimed_at?: string | null;
          claimed_by?: string | null;
          attempt_count?: number;
          max_attempts?: number;
          next_retry_at?: string | null;
          last_error?: string | null;
          status_token_hash?: string | null;
        };
        Update: {
          id?: string;
          user_id?: string;
          status?: string;
          confirmation_token_hash?: string;
          requested_at?: string;
          completed_at?: string | null;
          claimed_at?: string | null;
          claimed_by?: string | null;
          attempt_count?: number;
          max_attempts?: number;
          next_retry_at?: string | null;
          last_error?: string | null;
          status_token_hash?: string | null;
        };
        Relationships: TableRelationship[];
      };
      deletion_status_records: {
        Row: {
          id: string;
          status_token_hash: string;
          user_id_hash: string;
          status: string;
          requested_at: string;
          completed_at: string | null;
          expires_at: string;
          attempt_count: number;
          last_error_code: string | null;
        };
        Insert: {
          id?: string;
          status_token_hash: string;
          user_id_hash: string;
          status: string;
          requested_at?: string;
          completed_at?: string | null;
          expires_at: string;
          attempt_count?: number;
          last_error_code?: string | null;
        };
        Update: {
          id?: string;
          status_token_hash?: string;
          user_id_hash?: string;
          status?: string;
          requested_at?: string;
          completed_at?: string | null;
          expires_at?: string;
          attempt_count?: number;
          last_error_code?: string | null;
        };
        Relationships: TableRelationship[];
      };
      account_deletion_ledger: {
        Row: {
          deleted_user_id: string;
          completed_at: string;
          reapplied_after_restore_at: string | null;
        };
        Insert: {
          deleted_user_id: string;
          completed_at?: string;
          reapplied_after_restore_at?: string | null;
        };
        Update: {
          deleted_user_id?: string;
          completed_at?: string;
          reapplied_after_restore_at?: string | null;
        };
        Relationships: TableRelationship[];
      };
      tier_boards: {
        Row: {
          id: string;
          owner_id: string;
          kind: string;
          title: string;
          description: string;
          revision: number;
          draft_revision: number;
          created_at: string;
          updated_at: string;
          deleted_at: string | null;
        };
        Insert: {
          id: string;
          owner_id: string;
          kind: string;
          title: string;
          description?: string;
          revision?: number;
          draft_revision?: number;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Update: {
          id?: string;
          owner_id?: string;
          kind?: string;
          title?: string;
          description?: string;
          revision?: number;
          draft_revision?: number;
          created_at?: string;
          updated_at?: string;
          deleted_at?: string | null;
        };
        Relationships: TableRelationship[];
      };
      tier_rows: {
        Row: {
          board_id: string;
          id: string;
          label: string;
          color_key: string;
          position: number;
        };
        Insert: {
          board_id: string;
          id: string;
          label: string;
          color_key: string;
          position: number;
        };
        Update: {
          board_id?: string;
          id?: string;
          label?: string;
          color_key?: string;
          position?: number;
        };
        Relationships: TableRelationship[];
      };
      tier_items: {
        Row: {
          board_id: string;
          id: string;
          tier_id: string | null;
          position: number;
          media_id: string | null;
        };
        Insert: {
          board_id: string;
          id: string;
          tier_id?: string | null;
          position: number;
          media_id?: string | null;
        };
        Update: {
          board_id?: string;
          id?: string;
          tier_id?: string | null;
          position?: number;
          media_id?: string | null;
        };
        Relationships: TableRelationship[];
      };
      tier_publications: {
        Row: {
          board_id: string;
          share_id: string;
          version: number;
          draft_revision: number;
          published_at: string;
          snapshot: Json;
          media_ids: string[];
        };
        Insert: {
          board_id: string;
          share_id?: string;
          version?: number;
          draft_revision: number;
          published_at?: string;
          snapshot: Json;
          media_ids?: string[];
        };
        Update: {
          board_id?: string;
          share_id?: string;
          version?: number;
          draft_revision?: number;
          published_at?: string;
          snapshot?: Json;
          media_ids?: string[];
        };
        Relationships: TableRelationship[];
      };
      tier_mutation_receipts: {
        Row: {
          owner_id: string;
          operation_id: string;
          board_id: string;
          request_hash: string;
          operation_type: string;
          applied_revision: number;
          created_at: string;
        };
        Insert: {
          owner_id: string;
          operation_id: string;
          board_id: string;
          request_hash: string;
          operation_type: string;
          applied_revision: number;
          created_at?: string;
        };
        Update: {
          owner_id?: string;
          operation_id?: string;
          board_id?: string;
          request_hash?: string;
          operation_type?: string;
          applied_revision?: number;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      tier_profile_pins: {
        Row: {
          owner_id: string;
          board_id: string;
          position: number;
        };
        Insert: {
          owner_id: string;
          board_id: string;
          position: number;
        };
        Update: {
          owner_id?: string;
          board_id?: string;
          position?: number;
        };
        Relationships: TableRelationship[];
      };
      tier_reports: {
        Row: {
          id: string;
          reporter_key: string;
          board_id: string;
          publication_version: number;
          reason_code: string;
          status: string;
          operation_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          reporter_key: string;
          board_id: string;
          publication_version: number;
          reason_code: string;
          status?: string;
          operation_id: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          reporter_key?: string;
          board_id?: string;
          publication_version?: number;
          reason_code?: string;
          status?: string;
          operation_id?: string;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      tier_author_blocks: {
        Row: {
          blocker_id: string;
          blocked_id: string;
          created_at: string;
        };
        Insert: {
          blocker_id: string;
          blocked_id: string;
          created_at?: string;
        };
        Update: {
          blocker_id?: string;
          blocked_id?: string;
          created_at?: string;
        };
        Relationships: TableRelationship[];
      };
      tier_moderation: {
        Row: {
          board_id: string;
          status: string;
          reason_code: string | null;
          decided_at: string;
          decided_by: string;
          updated_at: string;
        };
        Insert: {
          board_id: string;
          status?: string;
          reason_code?: string | null;
          decided_at?: string;
          decided_by: string;
          updated_at?: string;
        };
        Update: {
          board_id?: string;
          status?: string;
          reason_code?: string | null;
          decided_at?: string;
          decided_by?: string;
          updated_at?: string;
        };
        Relationships: TableRelationship[];
      };
      tier_moderation_audit: {
        Row: {
          id: string;
          board_id: string;
          status: string;
          reason_code: string | null;
          decided_by: string;
          decided_at: string;
        };
        Insert: {
          id?: string;
          board_id: string;
          status: string;
          reason_code?: string | null;
          decided_by: string;
          decided_at?: string;
        };
        Update: {
          id?: string;
          board_id?: string;
          status?: string;
          reason_code?: string | null;
          decided_by?: string;
          decided_at?: string;
        };
        Relationships: TableRelationship[];
      };
    };
    Views: Record<string, never>;
    Functions: {
      read_catalog_response_cache: {
        Args: {
          p_cache_key: string;
        };
        Returns: Json;
      };
      write_catalog_response_cache: {
        Args: {
          p_cache_key: string;
          p_provider: string;
          p_media_id: string;
          p_policy_version: number;
          p_payload: Json;
          p_fetched_at: string;
          p_expires_at: string;
        };
        Returns: boolean;
      };
      is_active_account: {
        Args: {
          p_user_id: string;
        };
        Returns: boolean;
      };
      is_birth_date_adult: {
        Args: {
          p_birth_date: string;
        };
        Returns: boolean;
      };
      set_user_birth_date: {
        Args: {
          p_birth_date: string;
        };
        Returns: Json;
      };
      get_my_age_policy: {
        Args: Record<string, never>;
        Returns: Json;
      };
      recompute_user_stats: {
        Args: {
          p_user_id: string;
        };
        Returns: undefined;
      };
      get_public_profile_by_handle: {
        Args: {
          p_handle: string;
          p_locale?: string | undefined;
        };
        Returns: Json | null;
      };
      apply_tracking_action: {
        Args: {
          p_action_id: string;
          p_payload_hash: string;
          p_expected_revision: number;
          p_action: Json;
        };
        Returns: Json;
      };
      merge_guest_batch: {
        Args: {
          p_batch_id: string;
          p_payload: Json;
        };
        Returns: Json;
      };
      update_public_profile: {
        Args: {
          p_display_name: string;
          p_handle: string;
          p_bio: string | null;
          p_visibility: string;
          p_show_stats: boolean;
          p_show_showcase: boolean;
          p_highlight_media_ids: string[];
        };
        Returns: Json;
      };
      request_account_export: {
        Args: Record<string, never>;
        Returns: Json;
      };
      request_account_deletion: {
        Args: {
          p_confirmation: string;
        };
        Returns: Json;
      };
      get_account_deletion_status: {
        Args: {
          p_status_token: string;
        };
        Returns: Json;
      };
      get_account_sync_snapshot_meta: {
        Args: Record<string, never>;
        Returns: Json;
      };
      get_user_export_snapshot: {
        Args: {
          p_user_id: string;
        };
        Returns: Json;
      };
      claim_next_account_export_job: {
        Args: {
          p_worker_id: string;
        };
        Returns: Json | null;
      };
      claim_next_account_deletion_job: {
        Args: {
          p_worker_id: string;
        };
        Returns: Json | null;
      };
      reapply_post_backup_deletions: {
        Args: Record<string, never>;
        Returns: Json;
      };
      purge_provider_content: {
        Args: {
          p_provider: string;
          p_min_policy_version: number;
        };
        Returns: Json;
      };
      search_catalog_index: {
        Args: {
          p_query: string;
          p_kind?: string | null | undefined;
          p_locale?: string | undefined;
          p_region?: string | undefined;
          p_safe_mode?: boolean | undefined;
          p_offset?: number | undefined;
          p_limit?: number | undefined;
        };
        Returns: Json;
      };
      get_discovery_shelf_page: {
        Args: {
          p_kind?: string | null | undefined;
          p_genre?: string | null | undefined;
          p_year?: number | null | undefined;
          p_sort?: string | undefined;
          p_locale?: string | undefined;
          p_region?: string | undefined;
          p_safe_mode?: boolean | undefined;
          p_offset?: number | undefined;
          p_limit?: number | undefined;
          p_shelf_key?: string | null | undefined;
        };
        Returns: Json;
      };
      get_catalog_media_detail: {
        Args: {
          p_media_id: string;
          p_locale?: string | undefined;
          p_region?: string | undefined;
          p_safe_mode?: boolean | undefined;
        };
        Returns: Json | null;
      };
      claim_catalog_worker_job: {
        Args: {
          p_worker_id?: string | undefined;
          p_provider?: string | null | undefined;
        };
        Returns: Json | null;
      };
      commit_catalog_discover_batch: {
        Args: {
          p_items: Json;
          p_shelf_key: string;
          p_sort: string;
          p_checkpoint: Json;
        };
        Returns: Json;
      };
      commit_catalog_detail_batch: {
        Args: {
          p_details: Json;
          p_checkpoint: Json;
        };
        Returns: Json;
      };
      get_tier_board_manifest: {
        Args: Record<string, never>;
        Returns: Json;
      };
      get_tier_board: {
        Args: {
          p_board_id: string;
        };
        Returns: Json;
      };
      save_tier_board: {
        Args: {
          p_payload: Json;
        };
        Returns: Json;
      };
      preview_tier_publication: {
        Args: {
          p_board_id: string;
          p_locale?: string | undefined;
        };
        Returns: Json;
      };
      publish_tier_board: {
        Args: {
          p_payload: Json;
        };
        Returns: Json;
      };
      unpublish_tier_board: {
        Args: {
          p_payload: Json;
        };
        Returns: Json;
      };
      delete_tier_board: {
        Args: {
          p_payload: Json;
        };
        Returns: Json;
      };
      clone_public_tier_template: {
        Args: {
          p_payload: Json;
        };
        Returns: Json;
      };
      import_guest_tier_boards: {
        Args: {
          p_payload: Json;
        };
        Returns: Json;
      };
      set_profile_tier_pins: {
        Args: {
          p_board_ids: string[];
        };
        Returns: Json;
      };
      get_public_tier_board: {
        Args: {
          p_share_id: string;
          p_expected_kind: string;
          p_locale?: string | undefined;
          p_viewer_id?: string | null | undefined;
        };
        Returns: Json | null;
      };
      report_public_tier_board: {
        Args: {
          p_payload: Json;
        };
        Returns: Json;
      };
      block_tier_author_by_share: {
        Args: {
          p_share_id: string;
        };
        Returns: Json;
      };
      unblock_tier_author: {
        Args: {
          p_blocked_id: string;
        };
        Returns: Json;
      };
      moderate_tier_board: {
        Args: {
          p_board_id: string;
          p_status: string;
          p_reason_code: string | null;
          p_actor: string;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
